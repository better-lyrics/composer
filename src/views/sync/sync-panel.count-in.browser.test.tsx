import type { LyricLine } from "@braccato/insync/line";
import { mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { Activity } from "react";
import { describe, expect, it } from "vitest";
import { isCountingIn, togglePlayback } from "@/lib/sync-count-in";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { createAudioFile } from "@/test/audio-fixtures";
import { createLine } from "@/test/factories";
import { render } from "@/test/render";
import { SyncPanel } from "@/views/sync/sync-panel";

function load(lines: LyricLine[], countIn: number): void {
  useSettingsStore.setState({ syncCountIn: countIn });
  useAudioStore.setState({
    source: { type: "file", file: createAudioFile() },
    duration: 60,
    currentTime: 0,
    isPlaying: false,
  });
  useProjectStore.setState({ lines, activeTab: "sync", granularity: "word" });
}

function key(init: KeyboardEventInit, type: "keydown" | "keyup" = "keydown"): void {
  window.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }));
}

const space = () => key({ key: " ", code: "Space" });
const isPlaying = () => useAudioStore.getState().isPlaying;
const words = () => timedSyllables(mainTrack(useProjectStore.getState().lines[0]));

describe("Sync count-in", () => {
  it("counts in before playback starts when sync begins", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 1);
    await render(<SyncPanel />);
    space();
    expect(isCountingIn()).toBe(true);
    expect(isPlaying()).toBe(false);
    await expect.poll(isPlaying, { timeout: 2500 }).toBe(true);
    expect(isCountingIn()).toBe(false);
  });

  it("ignores taps while counting", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 3);
    await render(<SyncPanel />);
    space();
    space();
    space();
    expect(isCountingIn()).toBe(true);
    expect(words()).toEqual([]);
  });

  it("does not start a hold while counting", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 3);
    await render(<SyncPanel />);
    key({ key: "f", code: "KeyF" });
    expect(isCountingIn()).toBe(true);
    key({ key: "f", code: "KeyF" }, "keyup");
    expect(words()).toEqual([]);
    expect(isCountingIn()).toBe(true);
  });

  it("shows the intro dots in the carousel and the countdown in the footer", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 3);
    const screen = await render(<SyncPanel />);
    space();
    await expect.poll(() => screen.container.querySelector("[data-count-in-dots]")).not.toBeNull();
    await expect.poll(() => screen.container.textContent).toContain("close");
    await expect.element(screen.getByText("Starting in", { exact: true })).toBeInTheDocument();
    await expect
      .element(screen.getByRole("status").filter({ hasText: "Starting in" }))
      .toHaveTextContent("Starting in 3");
  });

  it("skips the wait on Escape and plays at once", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 3);
    const screen = await render(<SyncPanel />);
    space();
    await expect.poll(() => screen.container.querySelector("[data-count-in-dots]")).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(isCountingIn()).toBe(false);
    expect(isPlaying()).toBe(true);
    await expect.poll(() => screen.container.querySelector("[data-count-in-dots]")).toBeNull();
  });

  it("cancels when the Sync tab is hidden", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 3);
    const screen = await render(
      <Activity mode="visible">
        <SyncPanel />
      </Activity>,
    );
    space();
    expect(isCountingIn()).toBe(true);
    await screen.rerender(
      <Activity mode="hidden">
        <SyncPanel />
      </Activity>,
    );
    await expect.poll(isCountingIn).toBe(false);
    expect(isPlaying()).toBe(false);
  });

  it("cancels when Sync unmounts", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 3);
    const screen = await render(<SyncPanel />);
    space();
    await screen.unmount();
    expect(isCountingIn()).toBe(false);
  });

  it("clears the dots once playback starts", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 1);
    const screen = await render(<SyncPanel />);
    space();
    await expect.poll(isPlaying, { timeout: 2500 }).toBe(true);
    await expect.poll(() => screen.container.querySelector("[data-count-in-dots]")).toBeNull();
    await expect.element(screen.getByText("Starting in", { exact: true })).not.toBeInTheDocument();
  });

  describe("edge cases", () => {
    it("shows the dots on the first syncable line when the song opens with an empty line", async () => {
      load([createLine({ id: "gap", text: "" }), createLine({ id: "l1", text: "Hold me close" })], 3);
      const screen = await render(<SyncPanel />);
      space();
      await expect.poll(() => screen.container.querySelector("[data-count-in-dots]")).not.toBeNull();
    });

    it("regression: resuming partway through the first line plays at once without a count", async () => {
      load([createLine({ id: "l0", text: "Hold me close" })], 0);
      const screen = await render(<SyncPanel />);
      space();
      await expect.element(screen.getByRole("button", { name: /tap/i })).toBeInTheDocument();
      useAudioStore.setState({ currentTime: 1 });
      space();
      await expect.poll(() => words().length).toBe(1);
      useAudioStore.setState({ isPlaying: false });
      useSettingsStore.setState({ syncCountIn: 3 });
      await expect.element(screen.getByText(/Paused/)).toBeInTheDocument();
      space();
      expect(isCountingIn()).toBe(false);
      expect(isPlaying()).toBe(true);
    });

    it("regression: starting from a later line mid-song plays at once without a count", async () => {
      load(
        [
          createLine({ id: "l0", text: "First line", words: [{ text: "First line", begin: 1, end: 2 }] }),
          createLine({ id: "l1", text: "Hold me close" }),
        ],
        3,
      );
      const screen = await render(<SyncPanel />);
      const rows = () => screen.container.querySelectorAll<HTMLElement>('[role="button"][tabindex="-1"]');
      await expect.poll(() => rows().length).toBe(2);
      rows()[1].click();
      await expect.poll(() => rows()[1].getAttribute("aria-current")).toBe("true");
      useAudioStore.setState({ currentTime: 20 });
      space();
      expect(isCountingIn()).toBe(false);
      expect(isPlaying()).toBe(true);
      await expect.element(screen.getByText("Starting in", { exact: true })).not.toBeInTheDocument();
    });

    it("starts playback at once when the count-in is off", async () => {
      load([createLine({ id: "l0", text: "Hold me close" })], 0);
      await render(<SyncPanel />);
      space();
      expect(isCountingIn()).toBe(false);
      expect(isPlaying()).toBe(true);
    });
  });
});

describe("Sync count-in · regressions", () => {
  it("regression: a hold while audio already plays starts at once instead of counting in", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 3);
    useAudioStore.setState({ isPlaying: true, currentTime: 2 });
    await render(<SyncPanel />);
    key({ key: "f", code: "KeyF" });
    expect(isCountingIn()).toBe(false);
    await expect.poll(() => words().length).toBe(1);
    key({ key: "f", code: "KeyF" }, "keyup");
  });

  it("regression: play in edit mode at the song start plays at once", async () => {
    load([createLine({ id: "l0", text: "Hold me close", begin: 1, end: 2 })], 3);
    const screen = await render(<SyncPanel />);
    await screen.getByRole("button", { name: "Edit" }).click();
    togglePlayback();
    expect(isCountingIn()).toBe(false);
    expect(isPlaying()).toBe(true);
  });

  it("counts in again after leaving edit mode", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 3);
    const screen = await render(<SyncPanel />);
    await screen.getByRole("button", { name: "Edit" }).click();
    await screen.getByRole("button", { name: "Done" }).click();
    togglePlayback();
    expect(isCountingIn()).toBe(true);
  });

  it("regression: entering edit mode during the count-in cancels it so the song never plays", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 1);
    const screen = await render(<SyncPanel />);
    space();
    expect(isCountingIn()).toBe(true);
    await screen.getByRole("button", { name: "Edit" }).click();
    expect(isCountingIn()).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 1300));
    expect(isPlaying()).toBe(false);
  });

  it("regression: edit mode survives hiding the Sync tab", async () => {
    load([createLine({ id: "l0", text: "Hold me close", begin: 1, end: 2 })], 3);
    const screen = await render(
      <Activity mode="visible">
        <SyncPanel />
      </Activity>,
    );
    await screen.getByRole("button", { name: "Edit" }).click();
    await screen.rerender(
      <Activity mode="hidden">
        <SyncPanel />
      </Activity>,
    );
    await screen.rerender(
      <Activity mode="visible">
        <SyncPanel />
      </Activity>,
    );
    await expect.element(screen.getByRole("button", { name: "Done" })).toBeVisible();
  });
});

describe("Sync count-in · invariants", () => {
  it("never writes timing while counting", async () => {
    load([createLine({ id: "l0", text: "Hold me close" })], 3);
    await render(<SyncPanel />);
    space();
    space();
    key({ key: "f", code: "KeyF" });
    key({ key: "f", code: "KeyF" }, "keyup");
    expect(roleWords(useProjectStore.getState().lines[0], "main")).toBeUndefined();
    expect(useProjectStore.getState().history.length).toBe(0);
  });
});
