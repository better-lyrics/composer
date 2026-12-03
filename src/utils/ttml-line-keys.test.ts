import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { canonicalLineKeys, keyedExportLines } from "@braccato/insync/ttml/line-keys";
import { generateTTML } from "@braccato/insync/ttml/write";
import { describe, expect, it } from "vitest";
import { createLine } from "@/test/factories";

// -- Helpers ------------------------------------------------------------------

const METADATA = { title: "Song", artists: [], album: "", duration: 0 };
const SPANISH = (text: string) => ({
  es: { language: "es", main: { text }, origin: "manual" as const, sourceFingerprint: "fp" },
});

function exported(lines: Parameters<typeof generateTTML>[0]["lines"]): string {
  return generateTTML({ metadata: METADATA, agents: [], lines, splitChar: DEFAULT_SPLIT_CHARACTER });
}

const ALPHA = {
  ...createLine({ id: "a", text: "Alpha", begin: 1, end: 2 }),
  languages: { translations: SPANISH("Alfa") },
};
const BRAVO = {
  ...createLine({ id: "b", text: "Bravo", begin: 2, end: 3 }),
  languages: { translations: SPANISH("Bravo es") },
};
const CHARLIE = {
  ...createLine({ id: "c", text: "Charlie", begin: 3, end: 4 }),
  languages: { translations: SPANISH("Carlos") },
};

// -- Tests --------------------------------------------------------------------

describe("keyedExportLines", () => {
  it("numbers the timed lines in order, skipping lines without timing", () => {
    const blank = createLine({ id: "blank", text: "" });
    expect(
      keyedExportLines([ALPHA, blank, BRAVO], DEFAULT_SPLIT_CHARACTER).map(({ line, key }) => [line.id, key]),
    ).toEqual([
      ["a", "L1"],
      ["b", "L2"],
    ]);
  });
});

describe("keyedExportLines · the keys the export writes", () => {
  it("regression: numbers only the lines the export writes, so the keys have no gaps", () => {
    const timedBlank = createLine({ id: "timed-blank", text: "", begin: 1.5, end: 1.8 });
    expect(
      keyedExportLines([ALPHA, timedBlank, BRAVO], DEFAULT_SPLIT_CHARACTER).map(({ line, key }) => [line.id, key]),
    ).toEqual([
      ["a", "L1"],
      ["b", "L2"],
    ]);
    const keys = [...exported([ALPHA, timedBlank, BRAVO]).matchAll(/itunes:key="([^"]+)"/g)].map((match) => match[1]);
    expect(keys).toEqual(["L1", "L2"]);
  });

  it("numbers a line with only a background text", () => {
    const background = createLine({ id: "bg", text: "", begin: 1, end: 2, backgroundText: "ooh" });
    expect(keyedExportLines([background], DEFAULT_SPLIT_CHARACTER).map(({ key }) => key)).toEqual(["L1"]);
  });
});

describe("canonicalLineKeys", () => {
  it("sees a deleted line's renumbered keys as the same document", () => {
    const edited = exported([ALPHA, BRAVO, CHARLIE])
      .replace(/\n\s*<p [^>]*itunes:key="L2"[^>]*>Bravo<\/p>/, "")
      .replace(/\n\s*<text for="L2">Bravo es<\/text>/, "");
    expect(canonicalLineKeys(edited)).toBe(canonicalLineKeys(exported([ALPHA, CHARLIE])));
  });

  it("sees reordered lines as the same document as their regenerated export", () => {
    const original = exported([ALPHA, BRAVO]);
    const [first = "", second = ""] = original.match(/<p [^>]*>[\s\S]*?<\/p>/g) ?? [];
    const edited = original.replace(first, "\u0000").replace(second, first).replace("\u0000", second);
    expect(canonicalLineKeys(edited)).toBe(canonicalLineKeys(exported([BRAVO, ALPHA])));
  });

  it("sees an added paragraph without a key as the same document as its regenerated export", () => {
    const added = createLine({ id: "n", text: "New", begin: 5, end: 6 });
    const edited = exported([ALPHA]).replace(
      "\n    </div>",
      '\n      <p begin="0:05.000" end="0:06.000" ttm:agent="v1">New</p>\n    </div>',
    );
    expect(canonicalLineKeys(edited)).toBe(canonicalLineKeys(exported([ALPHA, added])));
  });

  describe("edge cases", () => {
    it("still tells a changed text apart", () => {
      const edited = exported([ALPHA]).replace(">Alfa<", ">Alfa!<");
      expect(canonicalLineKeys(edited)).not.toBe(canonicalLineKeys(exported([ALPHA])));
    });

    it("still tells a comment apart", () => {
      const edited = exported([ALPHA]).replace("<div>", "<div><!-- note -->");
      expect(canonicalLineKeys(edited)).not.toBe(canonicalLineKeys(exported([ALPHA])));
    });

    it("regression: accepts single-quoted line keys and references", () => {
      const edited = exported([ALPHA, BRAVO])
        .replaceAll(/itunes:key="(L\d)"/g, "itunes:key='$1'")
        .replaceAll(/<text for="(L\d)">/g, "<text for='$1'>");
      expect(canonicalLineKeys(edited)).toBe(canonicalLineKeys(exported([ALPHA, BRAVO])));
    });

    it("leaves a document without keys as it is", () => {
      const plain = '<tt><body><div><p begin="0:01.000" end="0:02.000">One</p></div></body></tt>';
      expect(canonicalLineKeys(plain)).toBe(plain);
    });
  });

  describe("invariants", () => {
    it("is idempotent", () => {
      const once = canonicalLineKeys(exported([ALPHA, BRAVO, CHARLIE]));
      expect(canonicalLineKeys(once)).toBe(once);
    });
  });
});
