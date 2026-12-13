import { mainBounds } from "@braccato/insync/line-bounds";
import { mainTrack } from "@braccato/insync/line-track";
import { beforeEach, expect, it } from "vitest";
import { timingSource } from "@/domain/alignment/review-state";
import { identifyAgent } from "@/lib/mcp/agent-identity";
import { deleteLines } from "@/lib/mcp/line-rows-tool";
import { setLineTiming, setWordTiming } from "@/lib/mcp/timing-tools";
import { adoptOpenProjectId } from "@/lib/open-project-session";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { createGroup, createLine } from "@/test/factories";

const project = useProjectStore.getState;
let agentKey: string;

beforeEach(() => {
  adoptOpenProjectId("project");
  project().restoreLyrics({ lines: [createLine({ id: "a", text: "stay" }), createLine({ id: "b" })] });
  ({ agentKey } = identifyAgent({ model: "first" }));
});

it("regression: undoing a second agent edit keeps the first timing unreviewed", () => {
  setLineTiming({ agentKey, lines: [{ lineId: "a", begin: 4, end: 5 }] });
  setLineTiming({ agentKey, lines: [{ lineId: "a", begin: 6, end: 7 }] });
  project().undo();
  const { lines, alignedTimings, agentTimings } = project();
  expect(timingSource(lines[0], alignedTimings, agentTimings)).toBe("agent");
});

it("regression: undoing a deletion restores the line's review note", () => {
  project().setReviewFlags([{ lineId: "a", note: "Check the fade" }]);
  deleteLines({ lineIds: ["a"] });
  project().undo();
  expect(project().reviewFlags.a).toBe("Check the fade");
});

it("regression: setting the main start preserves a backing vocal's lead", () => {
  project().restoreLyrics({
    lines: [
      createLine({
        id: "a",
        text: "stay",
        words: [{ text: "stay", begin: 10, end: 11 }],
        backgroundText: "oh",
        backgroundWords: [{ text: "oh", begin: 9, end: 9.5 }],
      }),
    ],
  });
  setLineTiming({ agentKey, lines: [{ lineId: "a", begin: 12 }] });
  expect(mainBounds(project().lines[0])?.begin).toBe(12);
});

it("regression: moving two linked copies in a batch shifts the shared row only once", () => {
  const lines = [10, 12, 20, 22].map((begin, index) =>
    createLine({
      id: `c${index}`,
      groupId: "chorus",
      instanceIdx: Math.floor(index / 2),
      templateLineIdx: index % 2,
      words: [{ text: "stay", begin, end: begin + 1 }],
      backgroundText: "oh",
      backgroundWords: [{ text: "oh", begin: begin - 0.5, end: begin - 0.2 }],
    }),
  );
  project().restoreLyrics({ lines, groups: [createGroup({ id: "chorus", sharesTiming: true })] });
  setLineTiming({
    agentKey,
    lines: [
      { lineId: "c1", clearWordTiming: true, syllables: [{ begin: 13, end: 14 }] },
      { lineId: "c3", begin: 23 },
    ],
  });
  expect(project().lines.map((line) => mainBounds(line)?.begin)).toEqual([10, 13, 20, 23]);
});

it("regression: reports a refused shared timing move to the caller", () => {
  useAudioStore.setState({ duration: 30 });
  const lines = [0, 24, 27.5].map((begin, instanceIdx) =>
    createLine({
      id: `c${instanceIdx}`,
      text: "I want",
      groupId: "g1",
      instanceIdx,
      templateLineIdx: 0,
      words: [
        { text: "I", sep: " ", begin, end: begin + 0.4 },
        { text: "want", begin: begin + 0.5, end: begin + 1 },
      ],
    }),
  );
  project().restoreLyrics({ lines, groups: [createGroup({ id: "g1", sharesTiming: true })] });
  const edits = mainTrack(project().lines[0]).syllables.map(({ id }) => ({
    lineId: "c0",
    syllableId: id,
    shiftMs: 7000,
  }));
  expect(() => setWordTiming({ agentKey, edits })).toThrow("placement-out-of-range");
});

it("regression: another client identifying itself cannot take credit for a timing write", () => {
  identifyAgent({ model: "second" });
  setLineTiming({ agentKey, lines: [{ lineId: "a", begin: 4, end: 5 }] });
  expect(project().agentModels).toEqual(["first"]);
});
