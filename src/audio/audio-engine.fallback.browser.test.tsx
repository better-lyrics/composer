import { AudioEngine } from "@/audio/audio-engine";
import { bibbyDeck } from "@/audio/bibby-deck";
import { useAudioStore } from "@/stores/audio";
import { createAudioFile } from "@/test/audio-fixtures";
import { allowConsole } from "@/test/console-guard";
import { render } from "@/test/render";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const LOAD = { timeout: 5000 };

describe("AudioEngine fallback to the browser's player", () => {
  beforeEach(() => {
    allowConsole(/\[BibbyDeck\]|\[BibbyMedia\]|\[AudioEngine\]/);
  });

  afterEach(() => {
    useAudioStore.setState({ source: null });
  });

  it("plays the original file when Bibby cannot decode it", async () => {
    await render(<AudioEngine />);
    const garbage = new File([new Uint8Array([1, 2, 3, 4, 5])], "broken.mp3", { type: "audio/mpeg" });
    useAudioStore.setState({ source: { type: "file", file: garbage } });
    await expect.poll(() => useAudioStore.getState().audioElement, LOAD).toBeInstanceOf(HTMLAudioElement);
    const served = await (await fetch(useAudioStore.getState().audioElement?.src ?? "")).arrayBuffer();
    expect(served.byteLength).toBe(garbage.size);
  });

  it("regression: takes over when the audio engine stops", async () => {
    await render(<AudioEngine />);
    useAudioStore.setState({ source: { type: "file", file: createAudioFile() } });
    await expect
      .poll(() => useAudioStore.getState().audioElement?.readyState, LOAD)
      .toBe(HTMLMediaElement.HAVE_ENOUGH_DATA);
    (await bibbyDeck()).node.dispatchEvent(new Event("processorerror"));
    await expect.poll(() => useAudioStore.getState().audioElement, LOAD).toBeInstanceOf(HTMLAudioElement);
  });
});
