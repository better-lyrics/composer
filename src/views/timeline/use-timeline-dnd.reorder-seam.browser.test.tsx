import { lineFromFields } from "@braccato/insync/line-from-fields";
import { mainTrack, timedSyllables } from "@braccato/insync/line-track";
import { computeSyllableGroups } from "@braccato/insync/word-syllable-groups";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderHook } from "vitest-browser-react";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { getSplitCharacter } from "@/utils/split-character";
import { useTimelineStore } from "@/views/timeline/timeline-store";
import { useTimelineDnd } from "@/views/timeline/use-timeline-dnd";
import {
  installScrollHost,
  makeReorderDragEndEvent,
  makeReorderDragStartEvent,
  POINTER_Y_MAIN,
} from "@/views/timeline/use-timeline-dnd.test-helpers";

describe("useTimelineDnd · within-track reorder seam", () => {
  let scrollHost: HTMLDivElement;

  beforeEach(() => {
    useAudioStore.setState({ duration: 30 });
    useTimelineStore.setState({ zoom: 100, rowHeights: {}, defaultRowHeight: 44, collapsedInstances: {} });
    useProjectStore.setState({
      lines: [
        lineFromFields(
          {
            id: "l1",
            text: "word1 word2 word3",
            agentId: "v1",
            words: [
              { id: "w1", text: "word1", sep: " ", begin: 0, end: 0.5, joinsNext: false },
              { id: "w2", text: "word2", sep: " ", begin: 1, end: 1.5, joinsNext: false },
              { id: "w3", text: "word3", sep: "", begin: 2, end: 2.5, joinsNext: false },
            ],
          },
          getSplitCharacter(),
        ),
      ],
    });
    scrollHost = installScrollHost();
  });

  afterEach(() => {
    scrollHost.remove();
  });

  it("keeps the dragged last word separate when it crosses a neighbor", async () => {
    const lines = useProjectStore.getState().lines;
    const { result } = await renderHook(() => useTimelineDnd(lines));

    result.current.handleDragStart(makeReorderDragStartEvent());
    window.dispatchEvent(new PointerEvent("pointermove", { clientX: 250, clientY: POINTER_Y_MAIN }));
    result.current.handleDragEnd(makeReorderDragEndEvent());

    const words = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(words.length).toBe(3);

    expect(computeSyllableGroups(words)).toEqual([]);

    const word3 = words.find((w) => w.text.trim() === "word3");
    expect(word3).toMatchObject({ text: "word3", sep: " " });
    expect(words[words.length - 1].sep.endsWith(" ")).toBe(false);

    expect(words.map((w) => w.text.trim())).toEqual(["word1", "word3", "word2"]);
  });
});
