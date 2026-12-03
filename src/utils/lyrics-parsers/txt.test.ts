import { fieldsOfLine } from "@braccato/insync/line-from-fields";
import { lineText } from "@braccato/insync/line-text";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { describe, expect, it } from "vitest";
import { GENIUS_PAGE_COPY } from "@/test/genius-fixtures";
import { parseTxt } from "@/utils/lyrics-parsers/txt";

const texts = (content: string) => parseTxt(content).lines.map((line) => lineText(line, DEFAULT_SPLIT_CHARACTER));

describe("parseTxt", () => {
  it("keeps a blank line between stanzas as an empty line", () => {
    expect(texts("First\nSecond\n\nThird")).toEqual(["First", "Second", "", "Third"]);
  });

  it("cleans stray split characters from the edges of each word", () => {
    expect(texts("|sec|ond|")).toEqual(["sec|ond"]);
  });

  it("trims each line", () => {
    expect(texts("  padded  \r\nnext")).toEqual(["padded", "next"]);
  });

  describe("edge cases", () => {
    it("drops blank lines before the first and after the last lyric", () => {
      expect(texts("\n\nOnly\n\n")).toEqual(["Only"]);
    });

    it("keeps each blank line of a longer gap", () => {
      expect(texts("A\n\n\nB")).toEqual(["A", "", "", "B"]);
    });

    it("returns no lines for whitespace only content", () => {
      expect(texts("  \n \n")).toEqual([]);
    });
  });

  describe("Genius lyrics", () => {
    it("drops section tags and page junk and declares credited singers", () => {
      const result = parseTxt(GENIUS_PAGE_COPY);
      expect(fieldsOfLine(result.lines[0], DEFAULT_SPLIT_CHARACTER)).toMatchObject({
        text: "Yeah, yeah",
        agentId: "v2",
      });
      expect(result.lines.some((line) => lineText(line, DEFAULT_SPLIT_CHARACTER).startsWith("["))).toBe(false);
      expect(result.agents?.map((agent) => agent.name)).toEqual(["Lead", "Drake", "Drake, Rihanna", "Rihanna"]);
    });

    it("regression: plain lyrics with one bracket line are unchanged", () => {
      expect(texts("[Chorus]\nHello")).toEqual(["[Chorus]", "Hello"]);
      expect(parseTxt("[Chorus]\nHello").agents).toBeUndefined();
    });
  });

  describe("invariants", () => {
    it("reports no timing and no issues", () => {
      const result = parseTxt("A\n\nB");
      expect(result.hasTimingData).toBe(false);
      expect(result.issues).toEqual([]);
    });
  });
});
