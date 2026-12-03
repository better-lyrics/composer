import { normalizeLoadedMetadata } from "@braccato/insync/project-normalize-metadata";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { generateProjectTtml } from "@braccato/insync/ttml/write";
import { describe, expect, it } from "vitest";
import { createLine } from "@/test/factories";
import { crossedProjectChange, keptTtmlEdit, typedTtmlEdit } from "@/views/export/ttml-edit-state";

// -- Fixtures -----------------------------------------------------------------

function exportOf(texts: string[], duration: number): string {
  return generateProjectTtml(
    {
      metadata: normalizeLoadedMetadata(null),
      agents: [],
      groups: [],
      lines: texts.map((text, index) => createLine({ id: `l${index}`, text, begin: index, end: index + 1 })),
    },
    duration,
    DEFAULT_SPLIT_CHARACTER,
  );
}

const SOURCE = exportOf(["Hello", "World"], 0);
const CHANGED = exportOf(["Hello", "Earth"], 0);

// -- Tests --------------------------------------------------------------------

describe("ttml edit state", () => {
  describe("typedTtmlEdit", () => {
    it("starts an unmarked edit on the current export", () => {
      expect(typedTtmlEdit(null, SOURCE, "typed", false)).toEqual({ source: SOURCE, content: "typed" });
    });

    it("keeps an edit on the same export unmarked", () => {
      expect(typedTtmlEdit({ source: SOURCE, content: "a" }, SOURCE, "b", false)).toEqual({
        source: SOURCE,
        content: "b",
      });
    });

    it("marks an edit typed after the project changed and rebases it", () => {
      expect(typedTtmlEdit({ source: SOURCE, content: "a" }, CHANGED, "b", false)).toEqual({
        source: CHANGED,
        content: "b",
        lyricsChanged: true,
      });
    });

    it("keeps the old source while a conflict is open", () => {
      const prev = { source: SOURCE, content: "a" };
      expect(typedTtmlEdit(prev, CHANGED, "b", true)).toEqual({ source: SOURCE, content: "b" });
    });

    it("keeps the mark once it is set", () => {
      expect(typedTtmlEdit({ source: SOURCE, content: "a", lyricsChanged: true }, SOURCE, "b", false)).toEqual({
        source: SOURCE,
        content: "b",
        lyricsChanged: true,
      });
    });
  });

  describe("keptTtmlEdit", () => {
    it("rebases a kept edit onto the current export and marks it", () => {
      expect(keptTtmlEdit({ source: SOURCE, content: "a" }, CHANGED)).toEqual({
        source: CHANGED,
        content: "a",
        lyricsChanged: true,
      });
    });

    it("keeps no edit when there is none", () => {
      expect(keptTtmlEdit(null, CHANGED)).toBeNull();
    });
  });

  describe("crossedProjectChange", () => {
    it("is false for an edit on the current export", () => {
      expect(crossedProjectChange({ source: SOURCE, content: "a" }, SOURCE)).toBe(false);
    });

    it("is true for an edit on an older export", () => {
      expect(crossedProjectChange({ source: SOURCE, content: "a" }, CHANGED)).toBe(true);
    });

    it("is true for a marked edit", () => {
      expect(crossedProjectChange({ source: SOURCE, content: "a", lyricsChanged: true }, SOURCE)).toBe(true);
    });
  });

  describe("regressions: the audio duration is not a project change", () => {
    it("regression: a duration that arrives late does not cross a project change", () => {
      expect(crossedProjectChange({ source: SOURCE, content: "a" }, exportOf(["Hello", "World"], 200))).toBe(false);
    });

    it("regression: missing audio after the edit started does not cross a project change", () => {
      const withAudio = exportOf(["Hello", "World"], 200);
      expect(crossedProjectChange({ source: withAudio, content: "a" }, SOURCE)).toBe(false);
    });

    it("regression: a relinked file with another duration does not cross a project change", () => {
      const before = exportOf(["Hello", "World"], 200);
      expect(crossedProjectChange({ source: before, content: "a" }, exportOf(["Hello", "World"], 201.5))).toBe(false);
    });

    it("regression: typing after a duration change does not mark the edit", () => {
      const later = exportOf(["Hello", "World"], 200);
      expect(typedTtmlEdit({ source: SOURCE, content: "a" }, later, "b", false)).toEqual({
        source: later,
        content: "b",
      });
    });

    it("regression: keeping edits over a duration change does not mark the edit", () => {
      const later = exportOf(["Hello", "World"], 200);
      expect(keptTtmlEdit({ source: SOURCE, content: "a" }, later)).toEqual({ source: later, content: "a" });
    });

    it("regression: a duration change still counts together with a lyrics change", () => {
      expect(crossedProjectChange({ source: SOURCE, content: "a" }, exportOf(["Hello", "Earth"], 200))).toBe(true);
    });
  });
});
