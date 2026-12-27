import { type BibbyDeck, bibbyDeck } from "@/audio/bibby-deck";
import { takeDecodedUrl } from "@/audio/decoded-source-audio";
import { stereoChannels } from "@/audio/stereo-downmix";

// -- Types ---------------------------------------------------------------------

interface PreparedTrack {
  deck: BibbyDeck;
  channels: Float32Array[];
  rate: number;
  duration: number;
}

// -- Functions -----------------------------------------------------------------

async function prepareTrack(url: string, blob: Blob | null): Promise<PreparedTrack> {
  const [, decoded] = await Promise.all([bibbyDeck(), takeDecodedUrl(url, blob)]);
  return {
    // Asked for again: an engine that stopped during the decode has been replaced
    deck: await bibbyDeck(),
    channels: stereoChannels(decoded.channels),
    rate: decoded.sampleRate,
    duration: decoded.duration,
  };
}

// -- Exports -------------------------------------------------------------------

export { prepareTrack };
export type { PreparedTrack };
