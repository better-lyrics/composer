import { BibbyMedia } from "@/audio/bibby-media";
import { useAudioStore } from "@/stores/audio";
import { createAudioFile } from "@/test/audio-fixtures";
import { expect } from "vitest";

// -- Functions -----------------------------------------------------------------

// A song loaded into Bibby and registered as the playing media, as the audio engine does. Undo with `releaseMedia`.
async function loadedBibbyMedia(file: File = createAudioFile()): Promise<BibbyMedia> {
  const media = new BibbyMedia();
  const url = URL.createObjectURL(file);
  media.setSource(url, file);
  useAudioStore.getState().registerAudioElement(media);
  await expect.poll(() => media.readyState, { timeout: 5000 }).toBe(HTMLMediaElement.HAVE_ENOUGH_DATA);
  return media;
}

function releaseMedia(media: BibbyMedia): void {
  media.destroy();
  URL.revokeObjectURL(media.src);
  if (useAudioStore.getState().audioElement === media) useAudioStore.getState().registerAudioElement(null);
}

// -- Exports -------------------------------------------------------------------

export { loadedBibbyMedia, releaseMedia };
