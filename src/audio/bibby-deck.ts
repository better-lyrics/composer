import { sharedAudioContext } from "@/audio/shared-audio-context";
import { type BibbyNode, compileBibby, createBibbyNode } from "bibby";
import processorUrl from "bibby/processor?url";
import wasmUrl from "bibby/wasm?url";

// -- Types ---------------------------------------------------------------------

interface BibbyDeck {
  node: BibbyNode;
  gain: GainNode;
}

// -- Constants -----------------------------------------------------------------

// A scrub with no new pointer move for this long lets go, so a playhead held still fades out.
const SCRUB_HOLD_S = 0.12;
// Scrubs keep pitch, so Bibby hears a change of scrub speed only after half a vocoder frame. Scrubbing on an engine
// with half the frame (scrubFrame 2) cuts that from about 46 ms to 23, so a drag that slows down onto a spot runs
// less far past it, and sounds smoother than a quarter frame. A drag that starts from rest restarts the stream
// (scrubRestart), and the gap to the pointer closes in 20 ms.
const SCRUB_FOLLOW = { scrubTime: 0.02, scrubRestart: 0.015, scrubFrame: 2 } as const;
const REPORT_INTERVAL_S = 1 / 60;
const DROP_DELAY_MS = 2000;
const LOG_PREFIX = "[BibbyDeck]";

// -- State ---------------------------------------------------------------------

let compiled: Promise<WebAssembly.Module> | null = null;
let deck: Promise<BibbyDeck> | null = null;
let dropTimer: ReturnType<typeof setTimeout> | null = null;

// -- Functions -----------------------------------------------------------------

// Compiling takes a while, so it starts as soon as a song is chosen, alongside the decode.
function compiledBibby(): Promise<WebAssembly.Module> {
  compiled ??= compileBibby(wasmUrl).catch((err: unknown) => {
    compiled = null;
    throw err;
  });
  return compiled;
}

// One node plays every song, its stems and its scrubs: it reuses its engine for a track like the last one.
// A failure is forgotten so the next call retries.
function bibbyDeck(): Promise<BibbyDeck> {
  deck ??= compiledBibby()
    .then((module) => createBibbyNode(sharedAudioContext(), { module, processorUrl }))
    .then((node) => {
      node.set({ reportInterval: REPORT_INTERVAL_S });
      const gain = new GainNode(node.context, { gain: 0 });
      node.connect(gain).connect(node.context.destination);
      // A stopped processor never answers again, so the next song gets a new one
      node.addEventListener("processorerror", () => {
        console.error(LOG_PREFIX, "the audio engine stopped");
        gain.disconnect();
        deck = null;
      });
      return { node, gain };
    })
    .catch((err: unknown) => {
      deck = null;
      throw err;
    });
  return deck;
}

// A song that goes is dropped a little later, so the next one can reuse its engine: making one stalls the audio
// thread for 15 to 25 ms. A song that loads in the meantime cancels the drop.
function releaseDeckTrack(released: BibbyDeck): void {
  claimDeck();
  released.node.pause();
  released.node.scrub(null);
  dropTimer = setTimeout(() => {
    dropTimer = null;
    released.node.drop().catch((err: unknown) => console.warn(LOG_PREFIX, "could not drop the released song", err));
  }, DROP_DELAY_MS);
}

function claimDeck(): void {
  if (dropTimer !== null) clearTimeout(dropTimer);
  dropTimer = null;
}

// -- Exports -------------------------------------------------------------------

export { SCRUB_FOLLOW, SCRUB_HOLD_S, bibbyDeck, claimDeck, compiledBibby, releaseDeckTrack };
export type { BibbyDeck };
