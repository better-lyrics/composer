import { mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { beforeEach, describe, expect, it } from "vitest";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { createLine } from "@/test/factories";
import { render } from "@/test/render";
import { firePointer, loadPlayingProject, setCurrentTime, setIsPlaying } from "@/test/sync-gesture-helpers";
import { SyncPanel } from "@/views/sync/sync-panel";

// These tests cover gestures and holds after playback starts, not the count-in before it.
beforeEach(() => {
  useSettingsStore.setState({ syncCountIn: 0 });
});

describe("SyncPanel · hold drained when the circles unmount", () => {
  it("closes the held word when the song ends mid-hold", async () => {
    loadPlayingProject();
    const screen = await render(<SyncPanel />);

    firePointer(screen.getByRole("button", { name: "Hold to sync" }).element(), "pointerdown");
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(5);

    setCurrentTime(7);
    setIsPlaying(false);

    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(7);
  });

  it("leaves the next tap behaving as a tap after the song ended mid-hold", async () => {
    loadPlayingProject();
    const screen = await render(<SyncPanel />);

    firePointer(screen.getByRole("button", { name: "Hold to sync" }).element(), "pointerdown");
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.length).toBe(1);

    setCurrentTime(7);
    setIsPlaying(false);
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(7);

    setIsPlaying(true);
    setCurrentTime(9);
    const holdCircle = screen.getByRole("button", { name: "Hold to sync" });
    await expect.poll(() => holdCircle.element().getAttribute("aria-pressed")).toBe("false");

    firePointer(screen.getByRole("button", { name: "Tap to sync" }).element(), "pointerdown");

    // A tap closes the word it writes; a hold-tap would leave end === begin.
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[1]?.begin).toBe(9);
    const tapped = roleWords(useProjectStore.getState().lines[0], "main")?.[1];
    expect(tapped?.end).toBeGreaterThan(9);
  });

  it("drains the hold when a hold-tap completes the song", async () => {
    loadPlayingProject("Hello");
    const screen = await render(<SyncPanel />);

    firePointer(screen.getByRole("button", { name: "Hold to sync" }).element(), "pointerdown");
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.length).toBe(1);

    setCurrentTime(7);
    firePointer(screen.getByRole("button", { name: "Tap to sync" }).element(), "pointerdown");
    await expect.element(screen.getByText("Sync complete!")).toBeInTheDocument();

    const existing = useProjectStore.getState().lines;
    useProjectStore.setState({ lines: [...existing, createLine({ text: "World" })] });

    await expect
      .poll(() => screen.getByRole("button", { name: "Hold to sync" }).element().getAttribute("aria-pressed"))
      .toBe("false");
  });
});

describe("SyncPanel · skipped hold", () => {
  it("regression: a hold whose start was skipped never holds, so a tap during it writes a closed word", async () => {
    loadPlayingProject();
    const zeroLength = [
      { text: "one", sep: " ", begin: 5, end: 5 },
      { text: "two", sep: " ", begin: 5, end: 5 },
    ];
    useProjectStore.setState({ lines: [createLine({ text: "one two three", words: zeroLength })] });
    const screen = await render(<SyncPanel />);
    setIsPlaying(false);
    await screen.getByRole("button", { name: "two", exact: true }).click();
    setIsPlaying(true);
    setCurrentTime(4);

    const holdCircle = screen.getByRole("button", { name: "Hold to sync" });
    firePointer(holdCircle.element(), "pointerdown");
    await expect.poll(() => holdCircle.element().getAttribute("aria-pressed")).toBe("false");
    expect(timedSyllables(mainTrack(useProjectStore.getState().lines[0]))[1]).toMatchObject({ begin: 5, end: 5 });

    setCurrentTime(6);
    firePointer(screen.getByRole("button", { name: "Tap to sync" }).element(), "pointerdown");
    await expect.poll(() => timedSyllables(mainTrack(useProjectStore.getState().lines[0]))[1]?.begin).toBe(6);
    for (const word of timedSyllables(mainTrack(useProjectStore.getState().lines[0])).slice(1)) {
      expect(word.end).toBeGreaterThan(word.begin);
    }
  });
});

describe("SyncPanel · hold pointer ownership", () => {
  it("ignores a release from a pointer that did not start the hold", async () => {
    loadPlayingProject();
    const screen = await render(<SyncPanel />);

    const holdCircle = screen.getByRole("button", { name: "Hold to sync" });
    firePointer(holdCircle.element(), "pointerdown", 1);
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(5);

    setCurrentTime(7);
    firePointer(holdCircle.element(), "pointerup", 2);

    await expect.poll(() => holdCircle.element().getAttribute("aria-pressed")).toBe("true");
    expect(timedSyllables(mainTrack(useProjectStore.getState().lines[0]))[0]?.end).toBe(5);

    setCurrentTime(8);
    firePointer(holdCircle.element(), "pointerup", 1);

    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(8);
  });

  it("lets a second finger drive the tap circle during a hold, the two-finger gesture", async () => {
    loadPlayingProject();
    const screen = await render(<SyncPanel />);

    firePointer(screen.getByRole("button", { name: "Hold to sync" }).element(), "pointerdown", 1);
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.length).toBe(1);

    setCurrentTime(7);
    firePointer(screen.getByRole("button", { name: "Tap to sync" }).element(), "pointerdown", 2);

    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[1]?.begin).toBe(7);
    expect(timedSyllables(mainTrack(useProjectStore.getState().lines[0]))[0]?.end).toBe(7);
  });

  it("releases a hold started after an earlier hold was drained by an unmount", async () => {
    loadPlayingProject();
    const screen = await render(<SyncPanel />);

    firePointer(screen.getByRole("button", { name: "Hold to sync" }).element(), "pointerdown", 3);
    setCurrentTime(6);
    setIsPlaying(false);
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(6);

    setIsPlaying(true);
    setCurrentTime(7);
    const holdCircle = screen.getByRole("button", { name: "Hold to sync" });
    firePointer(holdCircle.element(), "pointerdown", 9);
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[1]?.begin).toBe(7);

    setCurrentTime(9);
    firePointer(holdCircle.element(), "pointerup", 9);

    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[1]?.end).toBe(9);
  });
});

describe("SyncPanel · keyboard hold release", () => {
  function pressHoldKey(type: "keydown" | "keyup"): void {
    window.dispatchEvent(new KeyboardEvent(type, { key: "f", code: "KeyF", bubbles: true }));
  }

  function pressTapKey(): void {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true }));
  }

  function wordTimings(): number[][] | undefined {
    return roleWords(useProjectStore.getState().lines[0], "main")?.map((w) => [w.begin, w.end]);
  }

  it("closes the held word on keyup", async () => {
    loadPlayingProject();
    await render(<SyncPanel />);

    pressHoldKey("keydown");
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(5);

    setCurrentTime(7);
    pressHoldKey("keyup");

    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(7);
  });

  it("closes the held word when the window loses focus", async () => {
    loadPlayingProject();
    await render(<SyncPanel />);

    pressHoldKey("keydown");
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(5);

    setCurrentTime(7);
    window.dispatchEvent(new Event("blur"));

    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(7);
  });

  it("does not let a keyboard press take over a hold the pointer started", async () => {
    loadPlayingProject();
    const screen = await render(<SyncPanel />);

    firePointer(screen.getByRole("button", { name: "Hold to sync" }).element(), "pointerdown");
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(5);

    setCurrentTime(6);
    pressHoldKey("keydown");
    pressHoldKey("keyup");

    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(5);

    setCurrentTime(8);
    firePointer(screen.getByRole("button", { name: "Hold to sync" }).element(), "pointerup");

    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(8);
  });

  it("ignores a keyup that arrives after blur already closed the hold", async () => {
    loadPlayingProject();
    await render(<SyncPanel />);

    pressHoldKey("keydown");
    setCurrentTime(7);
    window.dispatchEvent(new Event("blur"));
    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.[0]?.end).toBe(7);

    setCurrentTime(9);
    pressHoldKey("keyup");

    await expect.poll(() => roleWords(useProjectStore.getState().lines[0], "main")?.length).toBe(1);
    expect(timedSyllables(mainTrack(useProjectStore.getState().lines[0]))[0]?.end).toBe(7);
  });

  it("regression: keeps the gap after gapless syllables when the next hold starts", async () => {
    loadPlayingProject("beau|ti day");
    await render(<SyncPanel />);

    pressHoldKey("keydown");
    await expect.poll(() => wordTimings()).toEqual([[5, 5]]);
    setCurrentTime(6);
    pressTapKey();
    await expect
      .poll(() => wordTimings())
      .toEqual([
        [5, 6],
        [6, 6],
      ]);
    setCurrentTime(7);
    pressHoldKey("keyup");
    await expect
      .poll(() => wordTimings())
      .toEqual([
        [5, 6],
        [6, 7],
      ]);

    setCurrentTime(8);
    pressHoldKey("keydown");
    await expect.poll(() => wordTimings()?.length).toBe(3);
    setCurrentTime(9);
    pressHoldKey("keyup");

    await expect
      .poll(() => wordTimings())
      .toEqual([
        [5, 6],
        [6, 7],
        [8, 9],
      ]);
  });
});
