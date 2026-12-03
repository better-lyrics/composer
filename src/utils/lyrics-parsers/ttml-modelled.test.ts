import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { generateProjectTtml } from "@braccato/insync/ttml/write";
import { describe, expect, it } from "vitest";
import { EDITED_TTML_PROJECTS } from "@/test/edited-ttml-projects";
import {
  buildAlternateBackgroundLanguageTtml,
  buildAlternateLanguageTtml,
  buildBackgroundVocalTtml,
  buildMatchingAlternateLanguageTtml,
  buildSyncedTtml,
} from "@/test/ttml-fixtures";
import { readTtmlDocument, unmodelledNodes } from "@/test/ttml-unmodelled";

describe("ttml modelled", () => {
  it("a Composer export has nothing to keep", () => {
    const exports = [
      buildSyncedTtml(30),
      buildBackgroundVocalTtml(),
      buildAlternateLanguageTtml(),
      buildAlternateBackgroundLanguageTtml(),
      buildMatchingAlternateLanguageTtml(),
      ...EDITED_TTML_PROJECTS.flatMap((build) => [
        generateProjectTtml(build(), 30, DEFAULT_SPLIT_CHARACTER, "word"),
        generateProjectTtml(build(), 30, DEFAULT_SPLIT_CHARACTER, "line"),
      ]),
    ];
    for (const ttml of exports) expect(unmodelledNodes(readTtmlDocument(ttml))).toEqual([]);
  });
});
