import { sharedAudioContext } from "@/audio/shared-audio-context";
import { createAudioFile } from "@/test/audio-fixtures";
import { loadedBibbyMedia, releaseMedia } from "@/test/playback-media";
import { describe, expect, it } from "vitest";

async function audioPlayedFor(seconds: number): Promise<void> {
  const until = sharedAudioContext().currentTime + seconds;
  await expect.poll(() => sharedAudioContext().currentTime, { timeout: 5000 }).toBeGreaterThan(until);
}

describe("BibbyMedia clock", () => {
  it("advances at the playback speed, holds while paused, and goes on from a seek", async () => {
    const media = await loadedBibbyMedia(createAudioFile("silence.wav", 30));
    try {
      media.muted = true;
      media.playbackRate = 0.5;
      await media.play();
      await expect.poll(() => media.currentTime, { timeout: 5000 }).toBeGreaterThan(0.05);
      const from = { song: media.currentTime, audio: sharedAudioContext().currentTime };
      await audioPlayedFor(0.8);
      const speed = (media.currentTime - from.song) / (sharedAudioContext().currentTime - from.audio);
      expect(speed).toBeGreaterThan(0.25);
      expect(speed).toBeLessThan(0.75);

      media.pause();
      const pausedAt = media.currentTime;
      await audioPlayedFor(0.2);
      expect(media.currentTime).toBe(pausedAt);

      media.currentTime = 20;
      await media.play();
      await expect.poll(() => media.currentTime, { timeout: 5000 }).toBeGreaterThan(20);
      expect(media.seeking).toBe(false);
    } finally {
      releaseMedia(media);
    }
  });

  it("regression: a play during a held scrub ends the scrub and plays", async () => {
    const media = await loadedBibbyMedia(createAudioFile("silence.wav", 30));
    try {
      media.muted = true;
      media.scrub(5, 0.01, 0);
      await media.play();
      await expect.poll(() => media.currentTime, { timeout: 5000 }).toBeGreaterThan(5);
    } finally {
      releaseMedia(media);
    }
  });
});
