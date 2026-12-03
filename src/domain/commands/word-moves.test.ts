/**
 * @vitest-environment node
 */

import { pasteLyrics } from "@braccato/insync/commands/edit-text";
import { duplicateWords, moveWords, moveWordsAcrossLines } from "@braccato/insync/commands/word-moves";
import type { LinkGroup } from "@braccato/insync/group";
import type { LineLanguages } from "@braccato/insync/language";
import { pieceOf, trackPieces } from "@braccato/insync/language-pieces";
import type { LyricLine } from "@braccato/insync/line";
import { lineText } from "@braccato/insync/line-text";
import { backgroundTrack, mainTrack, roleWords, type WordTrack } from "@braccato/insync/line-track";
import { addressOf } from "@braccato/insync/selection-resolve";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { beforeEach, describe, expect, it } from "vitest";
import { useProjectStore } from "@/stores/project";
import { createLine, createWord } from "@/test/factories";

const drift = createWord({ text: "drift", begin: 2, end: 2.5 });

beforeEach(() => {
  useProjectStore.getState().reset();
  useProjectStore
    .getState()
    .commit(
      pasteLyrics(useProjectStore.getState().lines, [
        createLine({ id: "a", text: "drift", words: [drift] }),
        createLine({ id: "b", text: "harbour", words: [createWord({ text: "harbour", begin: 2.1, end: 3 })] }),
      ]),
    );
});

describe("word move commands", () => {
  it("refuses a move onto a taken spot and leaves the lines alone", () => {
    const before = useProjectStore.getState().lines;
    const outcome = useProjectStore.getState().commit(
      moveWordsAcrossLines({
        addresses: [addressOf({ id: "a" }, "word", drift)],
        fromLineId: "a",
        targetLineId: "b",
        targetTrack: "word",
        timeDelta: 0,
        duration: 60,
      }),
    );
    expect(outcome).toEqual({ refused: { reason: "move", reject: "overlap" } });
    expect(useProjectStore.getState().lines).toBe(before);
  });

  it.each<[string, string, WordTrack]>([
    ["onto another line", "b", "word"],
    ["onto the background of its own line", "a", "bg"],
  ])("carries a moved word's reading %s", (_, targetLineId, targetTrack) => {
    const reading = (main: string, pieces = {}): LineLanguages => ({
      transliteration: {
        language: "ja-Latn",
        origin: "manual",
        sourceFingerprint: "",
        main: { text: main, pieces },
        bg: { text: "" },
      },
    });
    const [a, b] = useProjectStore.getState().lines;
    useProjectStore.setState({
      lines: [
        { ...a, languages: reading("dorifuto", { [drift.id]: { text: "dorifuto" } }) },
        { ...b, languages: reading("haabaa") },
      ],
    });
    useProjectStore.getState().commit(
      moveWordsAcrossLines({
        addresses: [addressOf({ id: "a" }, "word", drift)],
        fromLineId: "a",
        targetLineId,
        targetTrack,
        timeDelta: 2,
        duration: 60,
      }),
    );
    const lines = useProjectStore.getState().lines;
    const target = lines.find((line) => line.id === targetLineId);
    const side = targetTrack === "word" ? "main" : "bg";
    expect(target && pieceOf(trackPieces(target, side), drift)).toEqual({ text: "dorifuto" });
    expect(lines.find((line) => line.id === "a")?.languages?.transliteration?.main.pieces).toBeUndefined();
  });

  it("gives a duplicated word the reading of the word it copies", () => {
    const [a, b] = useProjectStore.getState().lines;
    const main = { text: "dorifuto", pieces: { [drift.id]: { text: "dorifuto" } } };
    const transliteration = { language: "ja-Latn", origin: "manual" as const, sourceFingerprint: "", main };
    useProjectStore.setState({ lines: [{ ...a, languages: { transliteration } }, b] });
    useProjectStore
      .getState()
      .commit(duplicateWords({ addresses: [addressOf({ id: "a" }, "word", drift)], timeDelta: 2, duration: 60 }));
    const [line] = useProjectStore.getState().lines;
    expect(roleWords(line, "main")?.map((word) => pieceOf(trackPieces(line, "main"), word))).toEqual([
      { text: "dorifuto" },
      { text: "dorifuto" },
    ]);
  });

  it("carries a reading held without a romanization onto another line", () => {
    const [a, b] = useProjectStore.getState().lines;
    useProjectStore.setState({
      lines: [{ ...a, languages: { heldReadings: { main: { [drift.id]: { text: "dorifuto" } } } } }, b],
    });
    useProjectStore.getState().commit(
      moveWordsAcrossLines({
        addresses: [addressOf({ id: "a" }, "word", drift)],
        fromLineId: "a",
        targetLineId: "b",
        targetTrack: "word",
        timeDelta: 2,
        duration: 60,
      }),
    );
    const [movedFrom, movedTo] = useProjectStore.getState().lines;
    expect(pieceOf(trackPieces(movedTo, "main"), drift)).toEqual({ text: "dorifuto" });
    expect(movedFrom.languages).toBeUndefined();
  });

  it("regression: the romanization of both lines follows a word moved between them", () => {
    const romanized = (line: LyricLine, readings: string[]): LyricLine => {
      const words = roleWords(line, "main") ?? [];
      const pieces = Object.fromEntries(words.map((word, index) => [word.id, { text: readings[index] }]));
      const main = { text: readings.join(" "), segments: [{ original: "", transliteration: "" }], pieces };
      return {
        ...line,
        languages: { transliteration: { language: "ja-Latn", origin: "manual", sourceFingerprint: "", main } },
      };
    };
    const from = createLine({
      id: "a",
      text: "drift away",
      words: [
        { text: "drift", sep: " ", begin: 2, end: 2.5 },
        { text: "away", begin: 2.5, end: 3 },
      ],
    });
    const to = createLine({ id: "b", text: "harbour", words: [{ text: "harbour", begin: 4, end: 5 }] });
    useProjectStore.setState({ lines: [romanized(from, ["dorifuto", "auei"]), romanized(to, ["haabaa"])] });
    const [moved] = roleWords(from, "main") ?? [];
    useProjectStore.getState().commit(
      moveWordsAcrossLines({
        addresses: [addressOf(from, "word", moved)],
        fromLineId: "a",
        targetLineId: "b",
        targetTrack: "word",
        timeDelta: 3.5,
        duration: 60,
      }),
    );
    const [movedFrom, movedTo] = useProjectStore.getState().lines;
    expect(movedFrom.languages?.transliteration?.main).toMatchObject({ text: "auei" });
    expect(movedTo.languages?.transliteration?.main).toMatchObject({ text: "haabaa  dorifuto" });
    expect(movedTo.languages?.transliteration?.main.segments).toBeUndefined();
  });
});

describe("word moves inside a group instance", () => {
  const chorusGroup = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 };
  const chorusLines = (instanceIdx: number, begin: number) => [
    createLine({
      id: `top-${instanceIdx}`,
      text: "We glow tonight",
      groupId: "g1",
      instanceIdx,
      templateLineIdx: 0,
      words: [
        { text: "We", sep: " ", begin, end: begin + 0.4 },
        { text: "glow", sep: " ", begin: begin + 0.4, end: begin + 0.9 },
        { text: "tonight", begin: begin + 0.9, end: begin + 1.5 },
      ],
    }),
    createLine({
      id: `bottom-${instanceIdx}`,
      text: "and burn",
      groupId: "g1",
      instanceIdx,
      templateLineIdx: 1,
      words: [
        { text: "and", sep: " ", begin: begin + 2, end: begin + 2.4 },
        { text: "burn", begin: begin + 2.4, end: begin + 3 },
      ],
    }),
  ];

  it("regression: a word moved between lines of one instance moves in every instance", () => {
    useProjectStore.getState().restoreLyrics({
      lines: [...chorusLines(0, 10), ...chorusLines(1, 40), ...chorusLines(2, 70)],
      groups: [chorusGroup],
    });
    const top = useProjectStore.getState().lines.find((line) => line.id === "top-1");
    const tonight = top && roleWords(top, "main")?.[2];
    if (!tonight) throw new Error("expected tonight in instance 2");

    useProjectStore.getState().commit(
      moveWordsAcrossLines({
        addresses: [addressOf({ id: "top-1" }, "word", tonight)],
        fromLineId: "top-1",
        targetLineId: "bottom-1",
        targetTrack: "word",
        timeDelta: 0.5,
        duration: 120,
      }),
    );

    for (const instanceIdx of [0, 1, 2]) {
      const bottom = useProjectStore.getState().lines.find((line) => line.id === `bottom-${instanceIdx}`);
      expect(roleWords(bottom, "main")?.[0].text).toBe("tonight");
      const topLine = useProjectStore.getState().lines.find((line) => line.id === `top-${instanceIdx}`);
      expect(roleWords(topLine, "main")?.map((word) => word.text)).toEqual(["We", "glow"]);
    }
  });

  it.each<[string, LinkGroup]>([
    ["on its own timing", chorusGroup],
    ["sharing timing", { ...chorusGroup, sharesTiming: true }],
  ])("regression: an instance missing one of the two lines keeps its words apart from the template, %s", (_, group) => {
    const [top0, bottom0] = chorusLines(0, 10);
    useProjectStore.getState().restoreLyrics({
      lines: [top0, { ...bottom0, detached: true }, ...chorusLines(1, 40), ...chorusLines(2, 70)],
      groups: [group],
    });
    const top = useProjectStore.getState().lines.find((line) => line.id === "top-1");
    const tonight = top && roleWords(top, "main")?.[2];
    if (!tonight) throw new Error("expected tonight in instance 2");
    let detachedIds: readonly string[] = [];
    useProjectStore.getState().commit(
      moveWordsAcrossLines(
        {
          addresses: [addressOf({ id: "top-1" }, "word", tonight)],
          fromLineId: "top-1",
          targetLineId: "bottom-1",
          targetTrack: "word",
          timeDelta: 0.5,
          duration: 120,
        },
        (ids) => {
          detachedIds = ids;
        },
      ),
    );

    const lineById = (id: string) => useProjectStore.getState().lines.find((line) => line.id === id);
    expect(detachedIds).toEqual(["top-0"]);
    expect(lineById("top-0")?.detached).toBe(true);
    expect(roleWords(lineById("top-0"), "main")?.map((word) => word.text)).toEqual(["We", "glow", "tonight"]);
    expect(roleWords(lineById("top-2"), "main")?.map((word) => word.text)).toEqual(["We", "glow"]);
    expect(roleWords(lineById("bottom-2"), "main")?.[0].text).toBe("tonight");
  });

  it("regression: a word moved onto its instance's detached line takes its old line out of the template", () => {
    const [top1, bottom1] = chorusLines(1, 40);
    useProjectStore.getState().restoreLyrics({
      lines: [...chorusLines(0, 10), top1, { ...bottom1, detached: true }, ...chorusLines(2, 70)],
      groups: [chorusGroup],
    });
    const tonight = roleWords(top1, "main")?.[2];
    if (!tonight) throw new Error("expected tonight in instance 2");
    useProjectStore.getState().commit(
      moveWordsAcrossLines({
        addresses: [addressOf({ id: "top-1" }, "word", tonight)],
        fromLineId: "top-1",
        targetLineId: "bottom-1",
        targetTrack: "word",
        timeDelta: 0.5,
        duration: 120,
      }),
    );
    const tops = useProjectStore.getState().lines.filter((line) => line.id.startsWith("top-"));
    expect(tops.filter((line) => !line.detached).map((line) => lineText(line, DEFAULT_SPLIT_CHARACTER))).toEqual([
      "We glow tonight",
      "We glow tonight",
    ]);
  });

  const wordTimes = (lineId: string) =>
    roleWords(
      useProjectStore.getState().lines.find((line) => line.id === lineId),
      "main",
    )?.map((word) => [word.text, word.begin, word.end]);

  const dragFirstWordPastSecond = (lineId: string, report?: (detachedIds: readonly string[]) => void) => {
    const line = useProjectStore.getState().lines.find((candidate) => candidate.id === lineId);
    const first = line && roleWords(line, "main")?.[0];
    if (!first) throw new Error(`expected a first word in ${lineId}`);
    useProjectStore
      .getState()
      .commit(
        moveWords({ addresses: [addressOf({ id: lineId }, "word", first)], timeDelta: 0.5, duration: 120 }, report),
      );
  };

  it("regression: a reorder in a group that does not share timing leaves the other instances alone", () => {
    useProjectStore.getState().restoreLyrics({
      lines: [...chorusLines(0, 10), ...chorusLines(1, 40)],
      groups: [chorusGroup],
    });
    const before = wordTimes("top-0");
    let detachedIds: readonly string[] = [];
    dragFirstWordPastSecond("top-1", (ids) => {
      detachedIds = ids;
    });

    expect(wordTimes("top-0")).toEqual(before);
    expect(wordTimes("top-1")?.map(([text]) => text)).toEqual(["glow", "We", "tonight"]);
    expect(detachedIds).toEqual(["top-1"]);
    expect(useProjectStore.getState().lines.find((line) => line.id === "top-1")?.detached).toBe(true);
  });
});

describe("word moves in partly timed lines", () => {
  const silver = createWord({ text: "Silver", sep: " ", begin: 1, end: 2 });
  const light = createWord({ text: "light", sep: " ", begin: 2, end: 3 });

  beforeEach(() => {
    useProjectStore.getState().reset();
    useProjectStore.getState().restoreLyrics({
      lines: [
        createLine({ id: "sky", text: "Silver light birds are flying", words: [silver, light] }),
        createLine({ id: "dance", text: "dancing", words: [createWord({ text: "dancing", begin: 6, end: 7 })] }),
      ],
      groups: [],
    });
  });

  const lineById = (id: string) => {
    const found = useProjectStore.getState().lines.find((line) => line.id === id);
    if (!found) throw new Error(`no line ${id}`);
    return found;
  };
  const endsItsWord = (id: string) => mainTrack(lineById(id)).syllables.at(-1)?.joinsNext;

  it("regression: a timed word moved before its neighbour keeps a space before the untimed rest", () => {
    useProjectStore
      .getState()
      .commit(moveWords({ addresses: [addressOf({ id: "sky" }, "word", light)], timeDelta: -2, duration: 60 }));
    expect(lineText(lineById("sky"), DEFAULT_SPLIT_CHARACTER)).toBe("light Silver birds are flying");
  });

  it("regression: a timed word moved out keeps a space between what stays and the untimed rest", () => {
    useProjectStore.getState().commit(
      moveWordsAcrossLines({
        addresses: [addressOf({ id: "sky" }, "word", light)],
        fromLineId: "sky",
        targetLineId: "dance",
        targetTrack: "word",
        timeDelta: 5,
        duration: 60,
      }),
    );
    expect(lineText(lineById("sky"), DEFAULT_SPLIT_CHARACTER)).toBe("Silver birds are flying");
    expect(lineText(lineById("dance"), DEFAULT_SPLIT_CHARACTER)).toBe("dancing light");
    expect(endsItsWord("dance")).toBe(false);
  });

  it("regression: a word moved into a partly timed line ends its word before the untimed rest", () => {
    const dancing = roleWords(lineById("dance"), "main")?.[0];
    if (!dancing) throw new Error("expected dancing");
    useProjectStore.getState().commit(
      moveWordsAcrossLines({
        addresses: [addressOf({ id: "dance" }, "word", dancing)],
        fromLineId: "dance",
        targetLineId: "sky",
        targetTrack: "word",
        timeDelta: -2.5,
        duration: 60,
      }),
    );
    expect(lineText(lineById("sky"), DEFAULT_SPLIT_CHARACTER)).toBe("Silver light dancing birds are flying");
    expect(endsItsWord("sky")).toBe(false);
  });

  it("regression: a word's last syllable moved before its first leaves no join at the end of the line", () => {
    const lan = createWord({ text: "Lan", sep: "", begin: 10, end: 10.5, joinsNext: true });
    const terns = createWord({ text: "terns", sep: "", begin: 10.5, end: 11 });
    useProjectStore.getState().restoreLyrics({
      lines: [createLine({ id: "glow", text: "Lanterns", words: [lan, terns] })],
      groups: [],
    });
    useProjectStore
      .getState()
      .commit(moveWords({ addresses: [addressOf({ id: "glow" }, "word", terns)], timeDelta: -1, duration: 60 }));
    expect(endsItsWord("glow")).toBe(false);
  });

  it("regression: a joined syllable moved onto an empty background lane ends that track", () => {
    const lan = createWord({ text: "Lan", sep: "", begin: 10, end: 10.5, joinsNext: true });
    const terns = createWord({ text: "terns", sep: "", begin: 10.5, end: 11 });
    useProjectStore.getState().restoreLyrics({
      lines: [createLine({ id: "glow", text: "Lanterns", words: [lan, terns] })],
      groups: [],
    });
    useProjectStore.getState().commit(
      moveWordsAcrossLines({
        addresses: [addressOf({ id: "glow" }, "word", lan)],
        fromLineId: "glow",
        targetLineId: "glow",
        targetTrack: "bg",
        timeDelta: 0,
        duration: 60,
      }),
    );
    expect(backgroundTrack(lineById("glow"))?.syllables.at(-1)?.joinsNext).toBe(false);
  });
});
