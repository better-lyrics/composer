import { createAudioFile } from "@/test/audio-fixtures";
import { loadedBibbyMedia, releaseMedia } from "@/test/playback-media";
import { describe, expect, it } from "vitest";

function settle(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("BibbyMedia clock", () => {
  it("advances at the playback speed, holds while paused, and goes on from a seek", async () => {
    const media = await loadedBibbyMedia(createAudioFile("silence.wav", 30));
    try {
      media.muted = true;
      media.playbackRate = 0.5;
      await media.play();
      await expect.poll(() => media.currentTime, { timeout: 2000 }).toBeGreaterThan(0.05);
      const from = { time: media.currentTime, at: performance.now() };
      await settle(800);
      const speed = (media.currentTime - from.time) / ((performance.now() - from.at) / 1000);
      expect(speed).toBeGreaterThan(0.4);
      expect(speed).toBeLessThan(0.6);

      media.pause();
      const pausedAt = media.currentTime;
      await settle(200);
      expect(media.currentTime).toBe(pausedAt);

      media.currentTime = 20;
      await media.play();
      await expect.poll(() => media.seeking, { timeout: 2000 }).toBe(false);
      await settle(300);
      expect(media.currentTime).toBeGreaterThan(20);
      expect(media.currentTime).toBeLessThan(20.5);
    } finally {
      releaseMedia(media);
    }
  });
});
