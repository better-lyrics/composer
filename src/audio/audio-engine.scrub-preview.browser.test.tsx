import { AudioEngine } from "@/audio/audio-engine";
import { scrubPreview } from "@/audio/scrub-preview";
import { useAudioStore } from "@/stores/audio";
import { createAudioFile } from "@/test/audio-fixtures";
import { render } from "@/test/render";
import { afterEach, describe, expect, it } from "vitest";

async function waitForScrubbable(timeout = 3000): Promise<void> {
  await expect
    .poll(
      () => {
        scrubPreview.play(0.01, 0.01);
        const installed = scrubPreview.getActiveSnippet() !== null;
        if (installed) scrubPreview.stop();
        return installed;
      },
      { timeout },
    )
    .toBe(true);
}

describe("AudioEngine scrub-preview integration", () => {
  afterEach(() => {
    scrubPreview.stop();
    useAudioStore.setState({ source: null });
  });

  it("scrubs the loaded file once it is decoded", async () => {
    await render(<AudioEngine />);
    useAudioStore.setState({ source: { type: "file", file: createAudioFile() } });
    await waitForScrubbable();
  });

  it("stops scrubbing when the source is set to null", async () => {
    await render(<AudioEngine />);
    useAudioStore.setState({ source: { type: "file", file: createAudioFile() } });
    await waitForScrubbable();

    useAudioStore.setState({ source: null });

    await expect
      .poll(
        () => {
          scrubPreview.play(0.01, 0.01);
          return scrubPreview.getActiveSnippet() === null;
        },
        { timeout: 200 },
      )
      .toBe(true);
  });
});
