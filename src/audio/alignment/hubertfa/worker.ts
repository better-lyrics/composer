/// <reference lib="webworker" />
// biome-ignore assist/source/organizeImports: the webworker triple-slash reference must stay before imports.
import japaneseDictionaryText from "@/audio/alignment/hubertfa/dictionary-ja.txt?raw";
import mandarinDictionaryText from "@/audio/alignment/hubertfa/dictionary-zh.txt?raw";
import { type G2pContext, type PhoneUnit, lineToPhoneUnits } from "@/audio/alignment/hubertfa/g2p";
import { createJapaneseReader } from "@/audio/alignment/hubertfa/japanese-tokenizer";
import { type Pronunciations, parseDictionary } from "@/audio/alignment/hubertfa/lexicon";
import type { AlignmentAssets } from "@/audio/alignment/hubertfa/model-registry";
import { type PhoneTable, parsePhoneTable } from "@/audio/alignment/hubertfa/readers/phone-table";
import type {
  AlignOutcome,
  InboundMessage,
  LineRequest,
  OutboundMessage,
} from "@/audio/alignment/hubertfa/worker-protocol";
import { alignPhones, ctcSpan, isLineFinder, lineFeeds, linesAround } from "@/audio/alignment/hubertfa/line-search";
import {
  type PhoneSequence,
  buildPhoneSequence,
  partIntervalsFromUnits,
  phonesByUnit,
  unitIntervalsFromPhones,
} from "@/audio/alignment/hubertfa/sequence";
import { answerShutdown } from "@/audio/end-worker";
import { type Backend, type Ort, type OrtSession, type OrtTensor, createSession, loadOrt } from "@/audio/ort-runtime";
import { chooseBackend } from "@/audio/separation/backend-selection";
import { type CachedModel, fetchAndCacheModel, readCachedModel } from "@/audio/separation/model-cache";
import { describeError, log } from "@/audio/separation/worker-log";
import { withoutAnchor } from "@/domain/alignment/anchor";
import { hasHan } from "@/domain/alignment/cjk";
import type { WordInterval } from "@/domain/alignment/words";

declare const self: DedicatedWorkerGlobalScope;

// -- Constants ----------------------------------------------------------------

const MODEL_SAMPLE_RATE = 44100;

// -- State --------------------------------------------------------------------

let ort: Ort | null = null;
let session: OrtSession | null = null;
let activeBackend: Backend = "wasm";
let dictionary: Pronunciations | null = null;
let modelAsset: CachedModel | null = null;
let modelLanguages: readonly string[] = [];
let phoneTable: PhoneTable | null = null;
let readJapanese: G2pContext["readJapanese"] = null;
let pinyinOf: G2pContext["pinyinOf"] = null;
const mandarinDictionary = parseDictionary(mandarinDictionaryText);
const japaneseDictionary = parseDictionary(japaneseDictionaryText);
let downloadAbort: AbortController | null = null;

// -- Functions ----------------------------------------------------------------

function post(message: OutboundMessage) {
  self.postMessage(message);
}

async function loadAsset(
  asset: CachedModel,
  signal: AbortSignal,
  onProgress: (loaded: number, total: number) => void,
): Promise<ArrayBuffer> {
  const cached = await readCachedModel(asset);
  if (cached) {
    onProgress(cached.byteLength, cached.byteLength);
    return cached;
  }
  return fetchAndCacheModel(asset, signal, onProgress);
}

// Mandarin readings load on the first line with Han characters read as Chinese.
async function loadPinyin(): Promise<NonNullable<G2pContext["pinyinOf"]>> {
  if (!pinyinOf) {
    const { pinyin } = await import("pinyin-pro");
    pinyinOf = (text) => {
      const syllables = pinyin(text, { toneType: "none", type: "all", v: true });
      return syllables.map((s) => (s.isZh ? s.pinyin : null));
    };
  }
  return pinyinOf;
}

async function handleInit(assets: AlignmentAssets, forceWasm?: boolean, japanese?: boolean) {
  modelAsset = assets.model;
  modelLanguages = assets.languages;
  phoneTable = null;
  downloadAbort = new AbortController();
  const { signal } = downloadAbort;
  const japaneseFiles = japanese && !readJapanese ? assets.japaneseDictionary : {};
  const files = [assets.dictionary, ...(assets.phones ? [assets.phones] : []), assets.model, ...Object.values(japaneseFiles)];
  const progress = new Map(files.map((file) => [file.url, [0, file.approxBytes]]));
  const report = () => {
    let loaded = 0;
    let total = 0;
    for (const [l, t] of progress.values()) {
      loaded += l;
      total += t;
    }
    post({ type: "init-progress", loaded, total });
  };
  const load = (file: CachedModel) =>
    loadAsset(file, signal, (loaded, total) => {
      progress.set(file.url, [loaded, total]);
      report();
    });

  let modelBytes: ArrayBuffer;
  try {
    dictionary = parseDictionary(new TextDecoder().decode(await load(assets.dictionary)));
    if (assets.phones) phoneTable = parsePhoneTable(JSON.parse(new TextDecoder().decode(await load(assets.phones))));
    if (Object.keys(japaneseFiles).length > 0) {
      readJapanese = await createJapaneseReader((name) => {
        const file = japaneseFiles[name];
        if (!file) throw new Error(`Unknown Japanese dictionary file ${name}`);
        return load(file);
      });
    }
    modelBytes = await load(assets.model);
  } catch (err) {
    if ((err as Error)?.name === "AbortError") {
      post({ type: "cancelled" });
      return;
    }
    post({ type: "error", code: "fetch-failed", message: describeError(err) });
    return;
  } finally {
    downloadAbort = null;
  }

  try {
    const choice = await chooseBackend(forceWasm);
    let backend: Backend = choice.backend;
    log(choice.backend === "webgpu" ? `alignment on WebGPU (${choice.adapterLabel})` : "alignment on WASM (CPU)");
    let runtime: Ort;
    try {
      runtime = await loadOrt(backend, false);
    } catch (err) {
      if (backend === "wasm") throw err;
      log(`WebGPU runtime failed to load (${describeError(err)}); falling back to WASM (CPU)`);
      backend = "wasm";
      runtime = await loadOrt(backend, false);
    }
    try {
      session = await createSession(runtime, modelBytes, backend);
    } catch (err) {
      if (backend === "wasm") throw err;
      log(`WebGPU session creation failed (${describeError(err)}); falling back to WASM (CPU)`);
      backend = "wasm";
      session = await createSession(runtime, modelBytes, backend);
    }
    ort = runtime;
    activeBackend = backend;
    post({ type: "init-done", backend, findsLines: isLineFinder(session) });
  } catch (err) {
    log("alignment init failed:", err);
    post({ type: "error", code: "ort-failed", message: describeError(err) });
  }
}

// Some GPUs fail kernels only at run time. Rebuild the session on the CPU from
// the download cache rather than failing every remaining line.
async function fallBackToWasm(reason: unknown): Promise<void> {
  if (!modelAsset || !ort) throw reason;
  log(`WebGPU run failed (${describeError(reason)}); switching alignment to WASM (CPU)`);
  // Caching is best effort, so with no free storage the model downloads again.
  downloadAbort = new AbortController();
  let modelBytes: ArrayBuffer;
  try {
    modelBytes = await loadAsset(modelAsset, downloadAbort.signal, () => {});
  } finally {
    downloadAbort = null;
  }
  await session?.release?.();
  session = await createSession(ort, modelBytes, "wasm");
  activeBackend = "wasm";
}

// The lines around the request's and what a model that finds lines is given beside the audio; null for any other.
async function lineInputs(request: LineRequest, own: PhoneSequence) {
  if (!session || !ort || !isLineFinder(session)) return null;
  const prepare = (words: string[][]) => prepareLine({ ...request, words, transliteration: null });
  const context = await linesAround(request, prepare, phoneTable?.rows ?? null);
  return { context, feeds: lineFeeds(ort, own, context, request.tap) };
}

async function runModel(samples: Float32Array, extra: Record<string, OrtTensor> = {}) {
  if (!session || !ort) throw new Error("Alignment model is not loaded.");
  const feeds = { waveform: new ort.Tensor("float32", samples, [1, samples.length]), ...extra };
  try {
    return await session.run(feeds);
  } catch (err) {
    if (activeBackend !== "webgpu") throw err;
    await fallBackToWasm(err);
    return session.run(feeds);
  }
}

type PreparedLine =
  | { kind: "ready"; units: PhoneUnit[]; guessed: string[]; sequence: PhoneSequence }
  | { kind: "done"; outcome: AlignOutcome };

// The line's phones, or the outcome when it has none to align. Null after posting an error.
async function prepareLine(request: Omit<LineRequest, "samples">) {
  const { sampleRate, words, hanReading, latinReader, transliteration } = request;
  if (!session || !ort || !dictionary) {
    post({ type: "error", code: "ort-failed", message: "Alignment model is not loaded." });
    return null;
  }
  if (sampleRate !== MODEL_SAMPLE_RATE) {
    post({
      type: "error",
      code: "bad-input",
      message: `Expected ${MODEL_SAMPLE_RATE} Hz audio, got ${sampleRate} Hz.`,
    });
    return null;
  }
  const lineText = words.flat().join("");
  const g2p = lineToPhoneUnits(words, {
    dictionaries: { en: dictionary, zh: mandarinDictionary, ja: japaneseDictionary },
    hanReading,
    pinyinOf: hanReading === "zh" && hasHan(lineText) ? await loadPinyin() : null,
    readJapanese,
    transliteration,
    latinReader,
    modelLanguages,
    phoneTable,
  });
  if (g2p.kind === "unknown") return { kind: "done", outcome: { kind: "unknown", words: g2p.words } } as const;
  const built = buildPhoneSequence(g2p.units, phoneTable?.rows ?? null);
  if (built.kind === "unknown") return { kind: "done", outcome: { kind: "unknown", words: built.words } } as const;
  if (built.kind === "nothing-to-align") return { kind: "done", outcome: { kind: "no-path" } } as const;
  return { kind: "ready", units: g2p.units, guessed: g2p.guessed, sequence: built.sequence } satisfies PreparedLine;
}

async function handleAlign(request: LineRequest, anchor: string[] | null) {
  const words = anchor ? [anchor, ...request.words] : request.words;
  const line = await prepareLine({ ...request, words });
  if (!line) return;
  if (line.kind === "done") {
    post({ type: "align-done", outcome: line.outcome });
    return;
  }
  try {
    const inputs = await lineInputs(request, line.sequence);
    const outputs = await runModel(request.samples, inputs?.feeds);
    // A wide window holds the neighbours' singing too: the line is aligned among their words, not alone. Gated
    // words go the same way with no neighbours given, for the model's line frames.
    const among = (request.wide || request.gated) && !anchor ? (inputs?.context ?? null) : null;
    const phones = alignPhones(line.units, line.sequence, among, request, outputs);
    if (!phones) {
      post({ type: "align-done", outcome: { kind: "no-path" } });
      return;
    }
    const unitIntervals = unitIntervalsFromPhones(phones, line.sequence, line.units.length);
    const unitPhones = phonesByUnit(phones, line.sequence, line.units);
    const parts = partIntervalsFromUnits(line.units, unitIntervals, words.flat(), unitPhones);
    const { intervals, splits, anchor: placed } = withoutAnchor(parts, anchor?.length ?? 0);
    post({
      type: "align-done",
      outcome: { kind: "aligned", intervals, guessed: line.guessed, splits, anchor: placed },
    });
  } catch (err) {
    post({ type: "error", code: "ort-failed", message: describeError(err) });
  }
}

// Where the line's phones are in the window, by CTC Viterbi; null, without a model run, when it has no CTC output.
async function handleLocate(request: LineRequest) {
  const line = await prepareLine(request);
  if (!line) return;
  let bounds: WordInterval | null = null;
  try {
    if (line.kind === "ready" && session?.outputNames.includes("ctc_logits")) {
      const feeds = (await lineInputs(request, line.sequence))?.feeds;
      bounds = ctcSpan(line.sequence, request, (await runModel(request.samples, feeds)).ctc_logits);
    }
  } catch (err) {
    post({ type: "error", code: "ort-failed", message: describeError(err) });
    return;
  }
  post({ type: "locate-done", bounds });
}

// -- Entry --------------------------------------------------------------------

self.addEventListener("message", (ev: MessageEvent<InboundMessage>) => {
  const msg = ev.data;
  // Anything that escapes (a lazily loaded chunk failing, say) must still answer, or the run waits forever.
  const answer = (work: Promise<void>) =>
    work.catch((err) => post({ type: "error", code: "align-failed", message: describeError(err) }));
  if (msg.type === "init") void handleInit(msg.assets, msg.forceWasm, msg.japanese);
  else if (msg.type === "align") void answer(handleAlign(msg, msg.anchor));
  else if (msg.type === "locate") void answer(handleLocate(msg));
  else if (msg.type === "cancel") downloadAbort?.abort();
  else if (msg.type === "shutdown") void answerShutdown(ort, [session], post);
});
