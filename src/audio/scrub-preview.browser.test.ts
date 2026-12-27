import type { BibbyMedia } from "@/audio/bibby-media";
import { scrubPreview } from "@/audio/scrub-preview";
import { useSettingsStore } from "@/stores/settings";
import { createAudioFile } from "@/test/audio-fixtures";
import { loadedBibbyMedia, releaseMedia } from "@/test/playback-media";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

describe("scrub-preview", () => {
  let media: BibbyMedia;

  beforeEach(async () => {
    media = await loadedBibbyMedia(createAudioFile("silence.wav", 2));
    media.muted = true;
  });

  afterEach(() => {
    scrubPreview.stop();
    releaseMedia(media);
  });

  test("play with no song loaded is a no-op", () => {
    releaseMedia(media);
    scrubPreview.play(0.5, 0.01);
    expect(scrubPreview.getActiveSnippet()).toBeNull();
  });

  test("a scrub follows the playhead and holds the time it was given", () => {
    scrubPreview.play(0.5, 0.01);
    expect(scrubPreview.getActiveSnippet()).toEqual({ time: 0.5 });
    expect(media.currentTime).toBe(0.5);
    scrubPreview.play(0.4, 0.01);
    expect(scrubPreview.getActiveSnippet()).toEqual({ time: 0.4 });
    expect(media.currentTime).toBe(0.4);
  });

  test("stop lets go and leaves the song where the scrub ended", async () => {
    scrubPreview.play(0.5, 0.01);
    scrubPreview.play(1.2, 0.01);
    scrubPreview.stop();
    expect(scrubPreview.getActiveSnippet()).toBeNull();
    await expect.poll(() => media.seeking).toBe(false);
    expect(media.currentTime).toBeCloseTo(1.2, 3);
  });

  test("regression: a seek during a scrub is announced, so the Timeline follows the playhead", async () => {
    scrubPreview.play(0.5, 0.01);
    let announced = 0;
    media.addEventListener("seeking", () => {
      announced += 1;
    });
    media.currentTime = 0.6;
    await expect.poll(() => announced).toBe(1);
  });

  test("a playing song does not scrub", async () => {
    await media.play();
    scrubPreview.play(0.5, 0.01);
    expect(scrubPreview.getActiveSnippet()).toBeNull();
  });

  test("play is a no-op when the audioScrubPreview setting is off", () => {
    useSettingsStore.setState({ audioScrubPreview: false });
    try {
      scrubPreview.play(0.5, 0.01);
      expect(scrubPreview.getActiveSnippet()).toBeNull();
    } finally {
      useSettingsStore.setState({ audioScrubPreview: true });
    }
  });

  test("regression: a held scrub fades out once events stop", async () => {
    scrubPreview.play(0.5, 0.01);
    scrubPreview.play(0.52, 0.01);
    await expect.poll(() => scrubPreview.getActiveSnippet(), { timeout: 1000, interval: 20 }).toBeNull();
  });

  test("regression: a held scrub at the end of the song fades out", async () => {
    scrubPreview.play(1.95, 0.01);
    await expect.poll(() => scrubPreview.getActiveSnippet(), { timeout: 1000, interval: 20 }).toBeNull();
  });
});
