import type { LyricLine } from "@braccato/insync/line";
import { mainTrack, timedSyllables } from "@braccato/insync/line-track";
import { skippedSharedInstances } from "@braccato/insync/sync-skipped-instances";
import { Toaster, toast } from "sonner";
import { beforeEach, describe, expect, it } from "vitest";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { createLine, createWords } from "@/test/factories";
import { GroupingNotices } from "@/test/grouping-notices";
import { render } from "@/test/render";
import { getSplitCharacter } from "@/utils/split-character";

// -- Fixtures -----------------------------------------------------------------

function twoWordLine(id: string, [first, second]: [string, string], begin: number, secondWordShift = 0) {
  return createLine({
    id,
    text: `${first}${second}`,
    words: createWords([
      { text: first, begin, end: begin + 1 },
      { text: second, begin: begin + 1 + secondWordShift, end: begin + 2 + secondWordShift },
    ]),
  });
}

function lineSynced(id: string, text: string, begin?: number) {
  return createLine({ id, text, ...(begin === undefined ? {} : { begin, end: begin + 2 }) });
}

function chorusLines(prefix: string, begin: number, secondWordShift = 0): LyricLine[] {
  return [
    twoWordLine(`${prefix}-a`, ["go ", "now"], begin, secondWordShift),
    twoWordLine(`${prefix}-b`, ["stay ", "here"], begin + 3),
    twoWordLine(`${prefix}-c`, ["come ", "home"], begin + 6),
  ];
}

function bridgeLines(prefix: string, begin: number, secondWordShift = 0): LyricLine[] {
  return [
    twoWordLine(`${prefix}-a`, ["hold ", "on"], begin, secondWordShift),
    twoWordLine(`${prefix}-b`, ["let ", "go"], begin + 3),
    twoWordLine(`${prefix}-c`, ["fall ", "down"], begin + 6),
  ];
}

const store = () => useProjectStore.getState();
const lineById = (id: string) => store().lines.find((line) => line.id === id);

async function renderBanner() {
  return render(
    <>
      <GroupingNotices />
      <Toaster />
    </>,
  );
}

// -- Tests --------------------------------------------------------------------

describe("Grouping notice", () => {
  it("renders nothing for an empty project", async () => {
    useProjectStore.setState({ lines: [] });
    const screen = await render(<GroupingNotices />);
    expect(screen.container.textContent ?? "").toBe("");
  });
});

describe("GroupingSuggestionsBanner · shared timing in new groups", () => {
  beforeEach(() => {
    useSettingsStore.setState({ shareTimingInNewGroups: true });
    useProjectStore.setState({ lines: [...chorusLines("one", 10), ...chorusLines("two", 40, 0.5)] });
    store().clearHistory();
  });

  it("shares every instance and realigns one with different timing without asking", async () => {
    const screen = await renderBanner();
    await screen.getByRole("button", { name: "Group them" }).click();

    await expect.poll(() => store().groups.length).toBe(1);
    expect(store().groups[0].sharesTiming).toBe(true);
    expect(store().groups[0].ownTimingInstances).toBeUndefined();
    expect(timedSyllables(mainTrack(lineById("two-a")!))[1].begin).toBe(41);
    await expect.element(screen.getByRole("button", { name: "Share anyway" })).not.toBeInTheDocument();
    await expect.element(screen.getByText(/kept (its|their) own timing/)).not.toBeInTheDocument();
    await expect.element(screen.getByText("The own timing of 1 instance was replaced.")).toBeVisible();

    await screen.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => store().groups).toEqual([]);
    expect(timedSyllables(mainTrack(lineById("two-a")!))[1].begin).toBe(41.5);
  });

  it("regression: shares a partly synced instance mid-sync, so sync skips it", async () => {
    useProjectStore.setState({
      lines: [
        lineSynced("one-a", "go now", 10),
        lineSynced("one-b", "stay here", 13),
        lineSynced("one-c", "come home", 16),
        lineSynced("two-a", "go now", 40),
        lineSynced("two-b", "stay here"),
        lineSynced("two-c", "come home"),
      ],
    });
    const screen = await renderBanner();
    await screen.getByRole("button", { name: "Group them" }).click();

    await expect.poll(() => store().groups.length).toBe(1);
    expect(store().groups[0].ownTimingInstances).toBeUndefined();
    expect(mainTrack(lineById("two-b")!).begin).toBe(43);
    expect(mainTrack(lineById("two-c")!).begin).toBe(46);
    expect(
      skippedSharedInstances(store().lines, store().groups, getSplitCharacter()).map((skipped) => skipped.lineIds),
    ).toEqual([["two-a", "two-b", "two-c"]]);
    toast("Grouping settled");
    await expect.element(screen.getByText("Grouping settled")).toBeVisible();
    expect(screen.container.ownerDocument.body.textContent).not.toContain("was replaced");
  });

  it("reports a partly synced instance whose synced lines move", async () => {
    useProjectStore.setState({
      lines: [
        lineSynced("one-a", "go now", 10),
        lineSynced("one-b", "stay here", 13),
        lineSynced("one-c", "hold on", 16),
        lineSynced("two-a", "go now", 40),
        lineSynced("two-b", "stay here", 44),
        lineSynced("two-c", "hold on"),
      ],
    });
    const screen = await renderBanner();
    await screen.getByRole("button", { name: "Group them" }).click();

    await expect.element(screen.getByText("The own timing of 1 instance was replaced.")).toBeVisible();
    expect(mainTrack(lineById("two-b")!).begin).toBe(43);
  });

  it("undoes the grouping and the realignment in one step", async () => {
    const screen = await renderBanner();
    await screen.getByRole("button", { name: "Group them" }).click();
    await expect.poll(() => store().groups.length).toBe(1);
    expect(timedSyllables(mainTrack(lineById("two-a")!))[1].begin).toBe(41);

    store().undo();

    expect(store().groups).toEqual([]);
    expect(lineById("two-a")?.groupId).toBeUndefined();
    expect(timedSyllables(mainTrack(lineById("two-a")!))[1].begin).toBe(41.5);
  });

  it("shares every group made by Group all", async () => {
    useProjectStore.setState({
      lines: [
        ...chorusLines("one", 10),
        ...chorusLines("two", 40, 0.5),
        ...bridgeLines("three", 60),
        ...bridgeLines("four", 80, 0.5),
      ],
    });
    const screen = await renderBanner();
    await screen.getByRole("button", { name: "Review" }).click();
    await screen.getByRole("button", { name: "Group all" }).click();

    await expect.poll(() => store().groups.map((group) => group.ownTimingInstances)).toEqual([undefined, undefined]);
    expect(timedSyllables(mainTrack(lineById("four-a")!))[1].begin).toBe(81);
    await expect.element(screen.getByText("The own timing of 2 instances was replaced.")).toBeVisible();
  });

  describe("edge cases", () => {
    it("keeps the own timing of an instance that would start before the song and says why", async () => {
      useProjectStore.setState({
        lines: [
          lineSynced("one-a", "go now", 10),
          lineSynced("one-b", "stay here", 13),
          lineSynced("one-c", "come home", 16),
          lineSynced("two-a", "go now"),
          lineSynced("two-b", "stay here", 1),
          lineSynced("two-c", "come home"),
        ],
      });
      const screen = await renderBanner();
      await screen.getByRole("button", { name: "Group them" }).click();

      await expect
        .element(screen.getByText("1 instance kept its own timing: the shared timing would start before the song"))
        .toBeInTheDocument();
      expect(store().groups[0].ownTimingInstances).toEqual([1]);
      expect(mainTrack(lineById("two-b")!).begin).toBe(1);
      expect(mainTrack(lineById("two-a")!).begin).toBeUndefined();
      await expect.element(screen.getByRole("button", { name: "Share anyway" })).not.toBeInTheDocument();
    });

    it("keeps the own timing of an instance that differs when no instance is fully synced and says why", async () => {
      useProjectStore.setState({
        lines: [
          twoWordLine("one-a", ["go ", "now"], 10),
          createLine({ id: "one-b", text: "stay here" }),
          createLine({ id: "one-c", text: "come home" }),
          twoWordLine("two-a", ["go ", "now"], 40, 0.5),
          createLine({ id: "two-b", text: "stay here" }),
          createLine({ id: "two-c", text: "come home" }),
        ],
      });
      const screen = await renderBanner();
      await screen.getByRole("button", { name: "Group them" }).click();

      await expect
        .element(
          screen.getByText(
            "1 instance kept its own timing. Sync one instance fully, then share it from its banner menu in the Timeline.",
          ),
        )
        .toBeInTheDocument();
      expect(store().groups[0].ownTimingInstances).toEqual([1]);
      expect(timedSyllables(mainTrack(lineById("two-a")!))[1].begin).toBe(41.5);
    });

    it("keeps the own timing of an instance that would run past the end of the song and says why", async () => {
      useAudioStore.setState({ duration: 300 });
      useProjectStore.setState({
        lines: [
          lineSynced("one-a", "go now", 10),
          lineSynced("one-b", "stay here", 60),
          lineSynced("one-c", "come home", 63),
          lineSynced("two-a", "go now", 280),
          lineSynced("two-b", "stay here"),
          lineSynced("two-c", "come home"),
        ],
      });
      const screen = await renderBanner();
      await screen.getByRole("button", { name: "Group them" }).click();

      await expect
        .element(
          screen.getByText("1 instance kept its own timing: the shared timing would run past the end of the song"),
        )
        .toBeInTheDocument();
      expect(store().groups[0].ownTimingInstances).toEqual([1]);
      expect(mainTrack(lineById("two-b")!).begin).toBeUndefined();
    });

    it("says where to look when instances kept their own timing for different reasons", async () => {
      useProjectStore.setState({
        lines: [
          lineSynced("one-a", "go now", 10),
          lineSynced("one-b", "stay here", 13),
          lineSynced("one-c", "come home", 16),
          lineSynced("two-a", "go now"),
          lineSynced("two-b", "stay here", 1),
          lineSynced("two-c", "come home"),
          twoWordLine("three-a", ["hold ", "on"], 60),
          createLine({ id: "three-b", text: "let go" }),
          createLine({ id: "three-c", text: "fall down" }),
          twoWordLine("four-a", ["hold ", "on"], 80, 0.5),
          createLine({ id: "four-b", text: "let go" }),
          createLine({ id: "four-c", text: "fall down" }),
        ],
      });
      const screen = await renderBanner();
      await screen.getByRole("button", { name: "Review" }).click();
      await screen.getByRole("button", { name: "Group all" }).click();

      await expect
        .element(
          screen.getByText(
            "2 instances kept their own timing. Share them from their banner menus in the Timeline to see why.",
          ),
        )
        .toBeInTheDocument();
    });

    it("changes nothing about timing and shows no toast when the setting is off", async () => {
      useSettingsStore.setState({ shareTimingInNewGroups: false });
      const screen = await renderBanner();
      await screen.getByRole("button", { name: "Group them" }).click();

      await expect.poll(() => store().groups.length).toBe(1);
      expect(store().groups[0].sharesTiming).toBeUndefined();
      expect(timedSyllables(mainTrack(lineById("two-a")!))[1].begin).toBe(41.5);
      await expect.element(screen.getByText(/kept (its|their) own timing/)).not.toBeInTheDocument();
    });
  });
});
