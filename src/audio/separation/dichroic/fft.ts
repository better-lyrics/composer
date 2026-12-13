// Voc_FT's STFT is 7680 points (2^9 * 3 * 5), which the power-of-two FFT in stft.ts can't do, so this is a
// mixed-radix Stockham FFT (radices 4, 2, 3, 5). Stockham sorts its output as it goes: no bit reversal pass.

// -- Types --------------------------------------------------------------------

interface MixedRadixFft {
  size: number;
  /** In-place forward DFT, X[k] = sum x[n] e^(-2 pi i k n / N). Returns the arrays that hold the result. */
  forward(re: Float64Array, im: Float64Array): { re: Float64Array; im: Float64Array };
}

interface Butterfly {
  re: Float64Array;
  im: Float64Array;
}

// -- Constants ----------------------------------------------------------------

const SIN_60 = Math.sin(Math.PI / 3);
const COS_72 = Math.cos((2 * Math.PI) / 5);
const COS_144 = Math.cos((4 * Math.PI) / 5);
const SIN_72 = Math.sin((2 * Math.PI) / 5);
const SIN_144 = Math.sin((4 * Math.PI) / 5);

// -- Pass ---------------------------------------------------------------------

function twiddled(y: Butterfly, at: number, br: number, bi: number, wr: number, wi: number): void {
  y.re[at] = br * wr - bi * wi;
  y.im[at] = br * wi + bi * wr;
}

// One Stockham pass: reads a_j = x[q + stride (p + j m)] and writes their DFT, output k twiddled by w_len^(p k), to
// y[q + stride (radix p + k)]. w_len^(p k) = w_N^(p k N / len), and p k N / len stays below N. The inputs are read
// into locals once and each radix only does its arithmetic: the transform runs about 1024 times a chunk.
function pass(
  radix: number,
  len: number,
  stride: number,
  cos: Float64Array,
  sin: Float64Array,
  x: Butterfly,
  y: Butterfly,
) {
  const m = len / radix;
  const step = stride * m;
  const twStep = cos.length / len;
  const xr = x.re;
  const xi = x.im;
  for (let p = 0; p < m; p++) {
    const tw = p * twStep;
    for (let q = 0; q < stride; q++) {
      const src = q + stride * p;
      const a0r = xr[src];
      const a0i = xi[src];
      const a1r = xr[src + step];
      const a1i = xi[src + step];
      const a2r = radix > 2 ? xr[src + 2 * step] : 0;
      const a2i = radix > 2 ? xi[src + 2 * step] : 0;
      const a3r = radix > 3 ? xr[src + 3 * step] : 0;
      const a3i = radix > 3 ? xi[src + 3 * step] : 0;
      const a4r = radix > 4 ? xr[src + 4 * step] : 0;
      const a4i = radix > 4 ? xi[src + 4 * step] : 0;
      let b0r: number;
      let b0i: number;
      let b1r: number;
      let b1i: number;
      let b2r = 0;
      let b2i = 0;
      let b3r = 0;
      let b3i = 0;
      let b4r = 0;
      let b4i = 0;
      if (radix === 2) {
        b0r = a0r + a1r;
        b0i = a0i + a1i;
        b1r = a0r - a1r;
        b1i = a0i - a1i;
      } else if (radix === 4) {
        const s02r = a0r + a2r;
        const s02i = a0i + a2i;
        const d02r = a0r - a2r;
        const d02i = a0i - a2i;
        const s13r = a1r + a3r;
        const s13i = a1i + a3i;
        const d13r = a1r - a3r;
        const d13i = a1i - a3i;
        b0r = s02r + s13r;
        b0i = s02i + s13i;
        b1r = d02r + d13i;
        b1i = d02i - d13r;
        b2r = s02r - s13r;
        b2i = s02i - s13i;
        b3r = d02r - d13i;
        b3i = d02i + d13r;
      } else if (radix === 3) {
        const tr = a1r + a2r;
        const ti = a1i + a2i;
        const mr = a0r - 0.5 * tr;
        const mi = a0i - 0.5 * ti;
        const sr = SIN_60 * (a1i - a2i);
        const si = -SIN_60 * (a1r - a2r);
        b0r = a0r + tr;
        b0i = a0i + ti;
        b1r = mr + sr;
        b1i = mi + si;
        b2r = mr - sr;
        b2i = mi - si;
      } else {
        const t1r = a1r + a4r;
        const t1i = a1i + a4i;
        const t2r = a2r + a3r;
        const t2i = a2i + a3i;
        const t3r = a1r - a4r;
        const t3i = a1i - a4i;
        const t4r = a2r - a3r;
        const t4i = a2i - a3i;
        const m1r = a0r + COS_72 * t1r + COS_144 * t2r;
        const m1i = a0i + COS_72 * t1i + COS_144 * t2i;
        const m2r = a0r + COS_144 * t1r + COS_72 * t2r;
        const m2i = a0i + COS_144 * t1i + COS_72 * t2i;
        // -i (s1 t3 + s2 t4) and -i (s2 t3 - s1 t4)
        const n1r = SIN_72 * t3i + SIN_144 * t4i;
        const n1i = -(SIN_72 * t3r + SIN_144 * t4r);
        const n2r = SIN_144 * t3i - SIN_72 * t4i;
        const n2i = -(SIN_144 * t3r - SIN_72 * t4r);
        b0r = a0r + t1r + t2r;
        b0i = a0i + t1i + t2i;
        b1r = m1r + n1r;
        b1i = m1i + n1i;
        b2r = m2r + n2r;
        b2i = m2i + n2i;
        b3r = m2r - n2r;
        b3i = m2i - n2i;
        b4r = m1r - n1r;
        b4i = m1i - n1i;
      }
      const dst = q + stride * radix * p;
      y.re[dst] = b0r;
      y.im[dst] = b0i;
      twiddled(y, dst + stride, b1r, b1i, cos[tw], sin[tw]);
      if (radix > 2) twiddled(y, dst + 2 * stride, b2r, b2i, cos[2 * tw], sin[2 * tw]);
      if (radix > 3) twiddled(y, dst + 3 * stride, b3r, b3i, cos[3 * tw], sin[3 * tw]);
      if (radix > 4) twiddled(y, dst + 4 * stride, b4r, b4i, cos[4 * tw], sin[4 * tw]);
    }
  }
}

// -- Plan ---------------------------------------------------------------------

function factorize(n: number): number[] {
  const radices: number[] = [];
  let rest = n;
  for (const radix of [4, 2, 3, 5]) {
    while (rest % radix === 0) {
      radices.push(radix);
      rest /= radix;
    }
  }
  if (rest !== 1) throw new Error(`FFT size ${n} has a prime factor above 5`);
  return radices;
}

function createFft(size: number): MixedRadixFft {
  const radices = factorize(size);
  const cos = new Float64Array(size);
  const sin = new Float64Array(size);
  for (let t = 0; t < size; t++) {
    cos[t] = Math.cos((2 * Math.PI * t) / size);
    sin[t] = -Math.sin((2 * Math.PI * t) / size);
  }
  const workRe = new Float64Array(size);
  const workIm = new Float64Array(size);

  return {
    size,
    forward(re, im) {
      let xr = re;
      let xi = im;
      let yr = workRe;
      let yi = workIm;
      let len = size;
      let stride = 1;
      for (const radix of radices) {
        pass(radix, len, stride, cos, sin, { re: xr, im: xi }, { re: yr, im: yi });
        len /= radix;
        [xr, yr] = [yr, xr];
        [xi, yi] = [yi, xi];
        stride *= radix;
      }
      if (xr !== re) {
        re.set(xr);
        im.set(xi);
      }
      return { re, im };
    },
  };
}

// -- Exports ------------------------------------------------------------------

export { createFft };
