// Leave CPU time for playback and editing. More than four threads gave little benefit on Dichroic 4x.
function wasmThreads(): number {
  if (!globalThis.crossOriginIsolated || typeof SharedArrayBuffer === "undefined") return 1;
  return Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 1) / 2)));
}

export { wasmThreads };
