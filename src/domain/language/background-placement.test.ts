import { alternateBackgroundPlacement } from "@braccato/insync/language-background-placement";
import type { LyricLine } from "@braccato/insync/line";
import { lineFromFields } from "@braccato/insync/line-from-fields";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { newWordId } from "@braccato/insync/word-id";
import type { WordTiming } from "@braccato/insync/word-timing";
import { describe, expect, it } from "vitest";
import { withFields } from "@/test/field-updates";

function timedLine(backgroundBegin: number, mainWords: WordTiming[]): LyricLine {
  return lineFromFields(
    {
      id: "line",
      agentId: "v1",
      text: "one two three",
      words: mainWords,
      backgroundText: "ooh",
      backgroundWords: [
        { id: newWordId(), text: "ooh", sep: "", begin: backgroundBegin, end: backgroundBegin + 0.4, joinsNext: false },
      ],
    },
    DEFAULT_SPLIT_CHARACTER,
  );
}

describe("alternateBackgroundPlacement", () => {
  it("places background content first when it starts before the foreground", () => {
    const line = timedLine(0.5, [
      { id: "w1", text: "one", sep: " ", begin: 1, end: 1.4, joinsNext: false },
      { id: "w2", text: "two", sep: "", begin: 1.4, end: 2, joinsNext: false },
    ]);

    expect(alternateBackgroundPlacement(line)).toEqual({ position: "front" });
  });

  it("places background content in a foreground timing break it fits inside", () => {
    const line = timedLine(2.5, [
      { id: "w3", text: "one", sep: " ", begin: 1, end: 1.4, joinsNext: false },
      { id: "w4", text: "two", sep: " ", begin: 2, end: 2.4, joinsNext: false },
      { id: "w5", text: "three", sep: "", begin: 3, end: 3.4, joinsNext: false },
    ]);

    expect(alternateBackgroundPlacement(line)).toEqual({ position: "middle", afterWordIndex: 1 });
  });

  it("places background content at the end when it overlaps the foreground", () => {
    const line = timedLine(2.2, [
      { id: "w6", text: "one", sep: " ", begin: 1, end: 1.4, joinsNext: false },
      { id: "w7", text: "two", sep: " ", begin: 2, end: 2.4, joinsNext: false },
      { id: "w8", text: "three", sep: "", begin: 3, end: 3.4, joinsNext: false },
    ]);

    expect(alternateBackgroundPlacement(line)).toEqual({ position: "end" });
  });

  it("places background content at the end when it outlasts the timing break", () => {
    const line = timedLine(2.7, [
      { id: "w9", text: "one", sep: " ", begin: 1, end: 1.4, joinsNext: false },
      { id: "w10", text: "two", sep: " ", begin: 2, end: 2.4, joinsNext: false },
      { id: "w11", text: "three", sep: "", begin: 2.9, end: 3.4, joinsNext: false },
    ]);

    expect(alternateBackgroundPlacement(line)).toEqual({ position: "end" });
  });

  it("defaults to the end when the foreground has no timing break", () => {
    const line = timedLine(1.2, [
      { id: "w12", text: "one", sep: " ", begin: 1, end: 1.4, joinsNext: false },
      { id: "w13", text: "two", sep: "", begin: 1.4, end: 2, joinsNext: false },
    ]);

    expect(alternateBackgroundPlacement(line)).toEqual({ position: "end" });
  });

  it("defaults to the end when alternate timing is unavailable", () => {
    const line = timedLine(1.2, [{ id: "w14", text: "one", sep: "", begin: 1, end: 2, joinsNext: false }]);
    line.tracks = withFields(line, { backgroundWords: undefined }).tracks;

    expect(alternateBackgroundPlacement(line)).toEqual({ position: "end" });
  });
});
