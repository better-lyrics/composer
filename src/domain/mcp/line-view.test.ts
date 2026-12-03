import { languageSourceFingerprint } from "@braccato/insync/language-fingerprint";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { describe, expect, it } from "vitest";
import { lineView } from "@/domain/mcp/line-view";
import { legacyLine } from "@/test/legacy-languages";

function autoAlignedLine(
  text: string,
  syllables: string[],
  reading: string,
  alignmentStatus: "inferred" | "unresolved" = "inferred",
) {
  return legacyLine({
    id: "line-1",
    agentId: "v1",
    text,
    words: syllables.map((syllable, index) => ({
      id: `w${index}`,
      text: syllable,
      sep: "",
      joinsNext: index < syllables.length - 1,
      begin: index,
      end: index + 1,
    })),
    transliteration: {
      language: "ko-Latn",
      text: reading,
      segments: [{ original: text, transliteration: reading }],
      origin: "import",
      sourceFingerprint: languageSourceFingerprint(DEFAULT_SPLIT_CHARACTER, text),
      alignmentStatus,
    },
  });
}

describe("lineView", () => {
  it("regression: shows the split Composer estimates for syllables auto-align left without a saved reading", () => {
    const view = (line: ReturnType<typeof autoAlignedLine>) => lineView(line, 0, DEFAULT_SPLIT_CHARACTER);
    const exact = view(autoAlignedLine("바|람|이", ["바", "람", "이"], "ba ram i"));
    expect(exact.syllables?.map((syllable) => syllable.transliteration)).toEqual(["ba", "ram", "i"]);
    expect(exact.issues).toEqual([]);
    expect(exact.transliteration).toMatchObject({ split: "estimated", alignment: "inferred" });

    const estimated = view(autoAlignedLine("바|람|이", ["바", "람", "이"], "barami"));
    expect(estimated.syllables?.every((syllable) => syllable.transliteration)).toBe(true);
    expect(estimated.issues).toEqual(["transliteration-alignment-needs-review"]);
    expect(estimated.transliteration).toMatchObject({ split: "estimated", alignment: "needs-review" });

    const staleUnresolved = view(autoAlignedLine("바|람|이", ["바", "람", "이"], "ba ram i", "unresolved"));
    expect(staleUnresolved.issues).toEqual([]);
  });
});
