import type { Agent } from "@braccato/insync/agent";
import { DEFAULT_AGENTS } from "@braccato/insync/agent-colors";
import type { ProjectMetadata } from "@braccato/insync/metadata";
import type { Part } from "@braccato/insync/part";
import type { DocPassthrough } from "@braccato/insync/passthrough";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { generateTTML } from "@braccato/insync/ttml/write";
import { describe, expect, it } from "vitest";
import { linesFromLink, type SavedLine } from "@/lib/saved-project";
import { type ConversionResult, convertViaParser, type ParserConversion } from "@/pages/converters/convert-via-parser";
import { LRC_OUTPUT, TTML_OUTPUT } from "@/pages/converters/output-formats";
import { WANDERLUST_QRC } from "@/test/qrc-fixtures";
import { FOREIGN_TTML_FIXTURES } from "@/test/ttml-foreign-fixtures";
import { missingUnmodelledNodes } from "@/test/ttml-unmodelled";

// -- Fixtures -----------------------------------------------------------------

const LRC_CONVERSION: ParserConversion = {
  extension: "lrc",
  granularity: "auto",
  emptyMessage: "No timed lines found.",
  failureMessage: "Could not parse LRC.",
  logLabel: "LRC",
};

const QRC_CONVERSION: ParserConversion = {
  extension: "qrc",
  granularity: "auto",
  emptyMessage: "No timed lines found.",
  failureMessage: "Could not parse QRC.",
  logLabel: "QRC",
};

const ELRC_INPUT = "[00:00.50]<00:00.50>Hello <00:01.00>world<00:01.50>";

interface ConvertedProject {
  version: number;
  metadata: ProjectMetadata;
  agents: Agent[];
  lines: SavedLine[];
  parts?: Part[];
  passthrough?: DocPassthrough;
  granularity: "line" | "word";
}

function expectConverted(result: ConversionResult): { output: string; projectPayload: string } {
  if ("error" in result) throw new Error(`expected a successful conversion, got "${result.error}"`);
  return result;
}

function projectOf(result: ConversionResult): ConvertedProject {
  return JSON.parse(expectConverted(result).projectPayload) as ConvertedProject;
}

// -- Tests --------------------------------------------------------------------

describe("convertViaParser", () => {
  it("produces TTML and a project payload from valid input", () => {
    const result = convertViaParser(LRC_CONVERSION, { input: ELRC_INPUT, filename: "input.lrc", format: TTML_OUTPUT });

    expect(expectConverted(result).output).toContain("<tt");
    expect(projectOf(result).lines).toHaveLength(1);
  });

  it("returns the empty message when nothing parses", () => {
    const result = convertViaParser(LRC_CONVERSION, {
      input: "not lyrics",
      filename: "input.lrc",
      format: TTML_OUTPUT,
    });

    expect(result).toEqual({ error: "No timed lines found." });
  });

  it("returns the empty message when the input reads as untimed text", () => {
    const result = convertViaParser(
      { ...LRC_CONVERSION, extension: "ttml" },
      { input: "plain words, no timing", filename: "input.ttml", format: LRC_OUTPUT },
    );

    expect(result).toEqual({ error: "No timed lines found." });
  });

  it("appends the extension when the filename lacks it", () => {
    const result = convertViaParser(LRC_CONVERSION, {
      input: "[00:00.50]Hello\n[00:02.00]",
      filename: "pasted",
      format: TTML_OUTPUT,
    });

    expect(expectConverted(result).output).toContain("<tt");
  });

  it("forces line granularity when configured to", () => {
    const result = convertViaParser(
      { ...LRC_CONVERSION, granularity: "line" },
      { input: ELRC_INPUT, filename: "input.lrc", format: TTML_OUTPUT },
    );

    expect(projectOf(result).granularity).toBe("line");
  });

  it("reports word granularity when the parsed lines carry word timing", () => {
    expect(
      projectOf(convertViaParser(LRC_CONVERSION, { input: ELRC_INPUT, filename: "input.lrc", format: TTML_OUTPUT }))
        .granularity,
    ).toBe("word");
  });

  it("reports line granularity when the parsed lines carry no word timing", () => {
    const result = convertViaParser(LRC_CONVERSION, {
      input: "[00:00.50]Hello\n[00:02.00]World",
      filename: "in.lrc",
      format: TTML_OUTPUT,
    });

    expect(projectOf(result).granularity).toBe("line");
  });

  it("carries parsed agents through instead of the default voice", () => {
    const result = convertViaParser(QRC_CONVERSION, {
      input: WANDERLUST_QRC,
      filename: "input.qrc",
      format: TTML_OUTPUT,
    });

    expect(projectOf(result).agents).toHaveLength(2);
    expect(expectConverted(result).output).toContain("Fox the Fox");
  });

  it("falls back to the shared default agent when the parser reports none", () => {
    const result = convertViaParser(LRC_CONVERSION, { input: ELRC_INPUT, filename: "input.lrc", format: TTML_OUTPUT });

    expect(projectOf(result).agents).toEqual(DEFAULT_AGENTS);
  });

  it("keeps the songwriters and extra fields the parser produced", () => {
    const result = convertViaParser(QRC_CONVERSION, {
      input: WANDERLUST_QRC,
      filename: "input.qrc",
      format: TTML_OUTPUT,
    });
    const { metadata } = projectOf(result);

    expect(metadata.songwriters?.length).toBeGreaterThan(0);
    expect(metadata.extra?.qrcLyricsBy).toBeTruthy();
    expect(expectConverted(result).output).toContain('key="songwriter"');
  });

  it("lifts title, artists and album out of the parsed metadata", () => {
    const result = convertViaParser(QRC_CONVERSION, {
      input: WANDERLUST_QRC,
      filename: "input.qrc",
      format: TTML_OUTPUT,
    });
    const { metadata } = projectOf(result);

    expect(metadata.title).toBe("Wanderlust");
    expect(metadata.artists).toEqual(["The Weeknd"]);
    expect(metadata.album).toBe("Kiss Land");
  });

  describe("edge cases", () => {
    it("returns the empty message for an empty input", () => {
      expect(convertViaParser(LRC_CONVERSION, { input: "", filename: "input.lrc", format: TTML_OUTPUT })).toEqual({
        error: "No timed lines found.",
      });
    });

    it("returns the empty message for whitespace-only input", () => {
      expect(
        convertViaParser(LRC_CONVERSION, { input: "   \n\t ", filename: "input.lrc", format: TTML_OUTPUT }),
      ).toEqual({
        error: "No timed lines found.",
      });
    });

    it("returns the configured empty message rather than a shared one", () => {
      const result = convertViaParser(
        { ...LRC_CONVERSION, emptyMessage: "No subtitle cues found." },
        { input: "not lyrics", filename: "input.lrc", format: TTML_OUTPUT },
      );

      expect(result).toEqual({ error: "No subtitle cues found." });
    });

    it("defaults title, artists and album when the parser reports no metadata", () => {
      const { metadata } = projectOf(
        convertViaParser(LRC_CONVERSION, { input: ELRC_INPUT, filename: "input.lrc", format: TTML_OUTPUT }),
      );

      expect(metadata.title).toBe("");
      expect(metadata.artists).toEqual([]);
      expect(metadata.album).toBe("");
    });

    it("zeroes the duration even when the source declares one", () => {
      const result = convertViaParser(LRC_CONVERSION, {
        input: "[length:03:20]\n[00:00.50]Hello",
        filename: "input.lrc",
        format: TTML_OUTPUT,
      });

      expect(projectOf(result).metadata.duration).toBe(0);
    });

    it("honours a filename that already carries the extension", () => {
      const result = convertViaParser(LRC_CONVERSION, {
        input: ELRC_INPUT,
        filename: "my-song.lrc",
        format: TTML_OUTPUT,
      });

      expect(expectConverted(result).output).toContain("<tt");
    });
  });

  describe("invariants", () => {
    it("describes the same lines in the TTML and in the project payload", () => {
      const result = convertViaParser(QRC_CONVERSION, {
        input: WANDERLUST_QRC,
        filename: "input.qrc",
        format: TTML_OUTPUT,
      });
      const { output: ttml } = expectConverted(result);
      const { lines } = projectOf(result);

      expect(ttml.match(/<p /g)).toHaveLength(lines.length);
    });

    it("names every agent a line references in the TTML head", () => {
      const result = convertViaParser(QRC_CONVERSION, {
        input: WANDERLUST_QRC,
        filename: "input.qrc",
        format: TTML_OUTPUT,
      });
      const { output: ttml } = expectConverted(result);
      const { agents, lines } = projectOf(result);

      for (const id of new Set(lines.flatMap((line) => line.tracks.flatMap((track) => track.agent ?? [])))) {
        expect(agents.some((agent) => agent.id === id)).toBe(true);
        expect(ttml).toContain(`<ttm:agent xml:id="${id}"`);
      }
    });

    it("produces the same output for the same input", () => {
      const first = projectOf(
        convertViaParser(QRC_CONVERSION, { input: WANDERLUST_QRC, filename: "input.qrc", format: TTML_OUTPUT }),
      );
      const second = projectOf(
        convertViaParser(QRC_CONVERSION, { input: WANDERLUST_QRC, filename: "input.qrc", format: TTML_OUTPUT }),
      );

      expect(first.lines.map(({ id, ...rest }) => rest)).toEqual(second.lines.map(({ id, ...rest }) => rest));
    });

    it("names the default agent Lead in the emitted TTML", () => {
      const result = convertViaParser(LRC_CONVERSION, {
        input: ELRC_INPUT,
        filename: "input.lrc",
        format: TTML_OUTPUT,
      });

      expect(expectConverted(result).output).toContain("<ttm:name>Lead</ttm:name>");
    });

    it("leaves the conversion config untouched", () => {
      const conversion: ParserConversion = { ...LRC_CONVERSION };
      convertViaParser(conversion, { input: ELRC_INPUT, filename: "input.lrc", format: TTML_OUTPUT });

      expect(conversion).toEqual(LRC_CONVERSION);
    });
  });

  describe("skipped lines", () => {
    it("counts the lines the parser could not read alongside the TTML", () => {
      const result = convertViaParser(LRC_CONVERSION, {
        input: "[00:01.00]Good\n[00:99.99]Bad\n[00:03.00]Also good\n[00:05.00]",
        filename: "input.lrc",
        format: TTML_OUTPUT,
      });

      expect(expectConverted(result).output).toContain("Also good");
      expect(result).toMatchObject({ skippedLines: 1 });
    });

    it("reports no skipped lines for valid input", () => {
      expect(
        convertViaParser(LRC_CONVERSION, { input: ELRC_INPUT, filename: "input.lrc", format: TTML_OUTPUT }),
      ).toMatchObject({
        skippedLines: 0,
      });
    });

    it("does not count a line whose extra tag was ignored but whose text was kept", () => {
      const result = convertViaParser(LRC_CONVERSION, {
        input: "[00:01.00][00:75.00]Chorus\n[00:05.00]Next",
        filename: "input.lrc",
        format: TTML_OUTPUT,
      });

      expect(result).toMatchObject({ skippedLines: 0 });
    });
  });

  it("carries a ttml file's unknown data and song parts through its link", () => {
    for (const [, source] of FOREIGN_TTML_FIXTURES) {
      const conversion = { ...LRC_CONVERSION, extension: "ttml" as const };
      const link = projectOf(convertViaParser(conversion, { input: source, filename: "in.ttml", format: LRC_OUTPUT }));
      const opened = generateTTML({ ...link, lines: linesFromLink(link), splitChar: DEFAULT_SPLIT_CHARACTER });

      expect(missingUnmodelledNodes(source, opened)).toEqual([]);
    }
  });
});
