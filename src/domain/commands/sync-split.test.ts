/**
 * @vitest-environment node
 */

import { pasteLyrics } from "@braccato/insync/commands/edit-text";
import { splitSyncWord } from "@braccato/insync/commands/sync";
import { lineText } from "@braccato/insync/line-text";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { describe, expect, it } from "vitest";
import { useProjectStore } from "@/stores/project";
import { createLine, createWords } from "@/test/factories";

describe("sync split", () => {
  it("regression: a sync split keeps the untimed rest of the line", () => {
    useProjectStore.getState().reset();
    const line = createLine({
      id: "l1",
      text: "Paper lanterns drifting over the water",
      words: [
        { text: "Paper ", begin: 1, end: 1.4 },
        { text: "lanterns ", begin: 1.4, end: 2 },
      ],
    });
    useProjectStore.getState().commit(pasteLyrics(useProjectStore.getState().lines, [line]));
    const split = createWords([
      { text: "lan", begin: 1.4, end: 1.7, joinsNext: true },
      { text: "terns ", begin: 1.7, end: 2 },
    ]);
    useProjectStore.getState().commit(splitSyncWord("l1", 1, split));

    const [after] = useProjectStore.getState().lines;
    expect(lineText(after, DEFAULT_SPLIT_CHARACTER)).toBe("Paper lan|terns drifting over the water");
  });
});
