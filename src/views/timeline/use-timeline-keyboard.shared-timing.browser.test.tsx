import type { LinkGroup } from "@braccato/insync/group";
import type { LyricLine } from "@braccato/insync/line";
import { mainTrack, timedSyllables } from "@braccato/insync/line-track";
import type { SyllableAddress } from "@braccato/insync/selection-model";
import { createRef } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { renderHook } from "vitest-browser-react";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { createGroup, createLine, createWord, createWords } from "@/test/factories";
import { storedWordAddress, wordAddress } from "@/test/word-address";
import { isMac } from "@/utils/platform";
import { useTimelineStore } from "@/views/timeline/timeline-store";
import { useTimelineKeyboard } from "@/views/timeline/use-timeline-keyboard";

// -- Helpers ------------------------------------------------------------------

const DURATION = 60;

const chorus = createLine({
  id: "c0",
  text: "go now",
  groupId: "g1",
  instanceIdx: 0,
  templateLineIdx: 0,
  words: createWords([
    { text: "go", sep: " ", begin: 3, end: 4 },
    { text: "now", begin: 4, end: 5 },
  ]),
});

const chorusSelection: SyllableAddress[] = [wordAddress(chorus, 0), wordAddress(chorus, 1)];

async function armTimeline(options: {
  lines: LyricLine[];
  groups: LinkGroup[];
  selection: SyllableAddress[] | (() => SyllableAddress[]);
}) {
  useAudioStore.setState({ currentTime: 6, duration: DURATION });
  useProjectStore.setState({ activeTab: "timeline", lines: options.lines, groups: options.groups });
  useProjectStore.getState().clearHistory();
  useSettingsStore.setState({ rollingEdit: false });
  const { selection } = options;
  useTimelineStore.setState({ selectedWords: typeof selection === "function" ? selection() : selection });
  const scrollContainerRef = createRef<HTMLDivElement | null>();
  await renderHook(() =>
    useTimelineKeyboard(
      scrollContainerRef,
      useProjectStore((state) => state.lines),
      DURATION,
    ),
  );
}

function pressModKey(key: string) {
  window.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey: isMac, ctrlKey: !isMac, bubbles: true }));
}

const store = () => useProjectStore.getState();
const lineById = (id: string) => store().lines.find((line) => line.id === id);

beforeEach(() => {
  useSettingsStore.setState({ shareTimingInNewGroups: true });
});

// -- Tests --------------------------------------------------------------------

describe("useTimelineKeyboard · shared timing", () => {
  it("shares timing in a group created from the selection", async () => {
    await armTimeline({
      lines: [createLine({ id: "a", text: "go now", words: [createWord({ text: "go now", begin: 1, end: 2 })] })],
      groups: [],
      selection: () => [storedWordAddress("a", 0, "word")],
    });

    pressModKey("g");

    await expect.poll(() => store().groups[0]?.sharesTiming).toBe(true);
  });

  it("creates an old group when the setting is off", async () => {
    useSettingsStore.setState({ shareTimingInNewGroups: false });
    await armTimeline({
      lines: [createLine({ id: "a", text: "go now", words: [createWord({ text: "go now", begin: 1, end: 2 })] })],
      groups: [],
      selection: () => [storedWordAddress("a", 0, "word")],
    });

    pressModKey("g");

    await expect.poll(() => store().groups.length).toBe(1);
    expect(store().groups[0].sharesTiming).toBeUndefined();
  });

  it("gives a duplicate of an own-timing instance the shared timing", async () => {
    const sharedChorus = createLine({
      id: "c2",
      text: "go now",
      groupId: "g1",
      instanceIdx: 2,
      templateLineIdx: 0,
      words: createWords([
        { text: "go", sep: " ", begin: 40, end: 41 },
        { text: "now", begin: 41.5, end: 42.5 },
      ]),
    });
    await armTimeline({
      lines: [chorus, createLine({ id: "e", text: "" }), sharedChorus],
      groups: [createGroup({ id: "g1", sharesTiming: true, ownTimingInstances: [0] })],
      selection: chorusSelection,
    });

    pressModKey("d");

    await expect.poll(() => lineById("e")?.instanceIdx).toBe(1);
    expect(timedSyllables(mainTrack(lineById("e")!))[1].begin).toBe(7.5);
  });

  describe("regressions", () => {
    it("regression: a duplicate placed in empty rows does not inherit a removed instance's own timing", async () => {
      await armTimeline({
        lines: [chorus, createLine({ id: "e", text: "" })],
        groups: [createGroup({ id: "g1", sharesTiming: true, ownTimingInstances: [1] })],
        selection: chorusSelection,
      });

      pressModKey("d");

      await expect.poll(() => lineById("e")?.instanceIdx).toBe(1);
      expect(store().groups[0].ownTimingInstances).toBeUndefined();
    });

    it("regression: undo removes the duplicate and restores the group in one step", async () => {
      await armTimeline({
        lines: [chorus, createLine({ id: "e", text: "" })],
        groups: [createGroup({ id: "g1", sharesTiming: true, ownTimingInstances: [1] })],
        selection: chorusSelection,
      });

      pressModKey("d");
      await expect.poll(() => lineById("e")?.instanceIdx).toBe(1);
      store().undo();

      expect(lineById("e")?.groupId).toBeUndefined();
      expect(store().groups[0].ownTimingInstances).toEqual([1]);
    });
  });
});
