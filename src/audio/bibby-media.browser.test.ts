import type { BibbyEventMap } from "bibby";
import { describe, expect, it } from "vitest";
import { heardContextTime } from "@/audio/bibby-clock";
import { bibbyDeck } from "@/audio/bibby-deck";
import { BibbyMedia } from "@/audio/bibby-media";
import { sharedAudioContext } from "@/audio/shared-audio-context";
import { createAudioFile } from "@/test/audio-fixtures";
import { loadedBibbyMedia, releaseMedia } from "@/test/playback-media";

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

  // The engine follows the playhead a latency (about 50 ms) late, so the time shown is where the sound is: lyrics timed
  // against the playhead would run ahead of the voice
  it("tells the time of the sound, not of the playhead running ahead of it", async () => {
    const media = await loadedBibbyMedia(createAudioFile("silence.wav", 30));
    const { node } = await bibbyDeck();
    const checked: { shown: number; sound: number; playhead: number }[] = [];
    const onState = ({ detail: report }: CustomEvent<BibbyEventMap["state"]>) => {
      // Listeners run in the order they were added, so the media has taken this report as its anchor already. Songs are
      // decoded at the context's rate. Past the first half second, so the time is not held where the run started.
      const rate = sharedAudioContext().sampleRate;
      if (!report.playing || report.heard < rate / 2) return;
      const elapsed = heardContextTime() - report.time;
      checked.push({
        shown: media.currentTime,
        sound: report.heard / rate + elapsed,
        playhead: report.position / rate + elapsed,
      });
    };
    node.addEventListener("state", onState);
    try {
      media.muted = true;
      await media.play();
      await expect.poll(() => checked.length, { timeout: 5000 }).toBeGreaterThan(10);
      for (const { shown, sound, playhead } of checked) {
        expect(playhead - sound).toBeGreaterThan(0.03);
        expect(Math.abs(shown - sound)).toBeLessThan(0.01);
      }
    } finally {
      node.removeEventListener("state", onState);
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

  it("scrubs on the frame asked for, and plays on the full frame", async () => {
    const media = await loadedBibbyMedia(createAudioFile("silence.wav", 30));
    const { node } = await bibbyDeck();
    try {
      media.muted = true;
      media.scrub(5, 0.01, 0, 1024);
      await expect.poll(() => node.state?.fftSize, { timeout: 5000 }).toBe(1024);
      await media.play();
      await expect.poll(() => node.state?.fftSize, { timeout: 5000 }).toBeGreaterThanOrEqual(4096);
    } finally {
      releaseMedia(media);
    }
  });

  it("regression: play requested during decode does not inherit the previous song's scrub frame", async () => {
    const first = await loadedBibbyMedia(createAudioFile("first.wav", 5));
    const { node } = await bibbyDeck();
    try {
      first.muted = true;
      first.scrub(1, 0.01, 0, 512);
      await expect.poll(() => node.state?.fftSize, { timeout: 5000 }).toBe(512);
    } finally {
      releaseMedia(first);
    }

    const next = new BibbyMedia();
    try {
      const file = createAudioFile("next.wav", 5);
      next.muted = true;
      next.setSource(URL.createObjectURL(file), file);
      await next.play();
      await expect.poll(() => next.currentTime, { timeout: 5000 }).toBeGreaterThan(0);
      expect(node.state?.fftSize).toBeGreaterThanOrEqual(4096);
    } finally {
      releaseMedia(next);
    }
  });
});
