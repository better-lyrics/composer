import { languageSourceFingerprint } from "@braccato/insync/language-fingerprint";
import { getLanguageReviewTracks } from "@braccato/insync/language-review";
import type { LyricLine } from "@braccato/insync/line";
import { lineText } from "@braccato/insync/line-text";
import { mainTrack, timedSyllables } from "@braccato/insync/line-track";
import { newWordId } from "@braccato/insync/word-id";
import { describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { useProjectStore } from "@/stores/project";
import { createGroup } from "@/test/factories";
import { type LegacyWord, legacyLanguages, legacyLine, legacyWords } from "@/test/legacy-languages";
import { render } from "@/test/render";
import { getSplitCharacter } from "@/utils/split-character";
import { TransliterationAlignmentModal } from "@/views/languages/transliteration-alignment-modal";

// -- Fixtures -----------------------------------------------------------------

function setupLine({
  text = "가나",
  words = [
    { id: newWordId(), text: "가", sep: "", begin: 0, end: 0.5, joinsNext: true },
    { id: newWordId(), text: "나", sep: "", begin: 0.5, end: 1, joinsNext: false },
  ],
  language = "ko-Latn",
  transliterationText,
  withTransliteration = true,
}: {
  text?: string;
  words?: LegacyWord[];
  language?: string;
  transliterationText?: string;
  withTransliteration?: boolean;
} = {}): LyricLine {
  const line: LyricLine = legacyLine({
    id: "l1",
    agentId: "v1",
    text,
    words,
    ...(withTransliteration
      ? {
          transliteration: {
            language,
            text: transliterationText ?? "gana",
            segments: [],
            origin: "manual",
            sourceFingerprint: languageSourceFingerprint(getSplitCharacter(), text),
          },
        }
      : {}),
  });
  useProjectStore.getState().restoreLyrics({ lines: [line] });
  return line;
}

function readingWords(line: LyricLine): LegacyWord[] {
  return legacyWords(timedSyllables(mainTrack(line)), line.languages) ?? [];
}

// -- Tests --------------------------------------------------------------------

describe("TransliterationAlignmentModal", () => {
  describe("happy path", () => {
    it("renders the dialog with the word select and syllable chips", async () => {
      const line = setupLine();
      const screen = await render(<TransliterationAlignmentModal line={line} field="words" onClose={() => {}} />);
      await expect.element(screen.getByRole("dialog", { name: "Align timing" })).toBeInTheDocument();
      await expect.element(screen.getByRole("button", { name: "Original word to align" })).toHaveTextContent("1. 가나");
      await expect.element(screen.getByText("0:00.000 - 0:00.500")).toBeInTheDocument();
      await expect.element(screen.getByRole("button", { name: "Save", exact: true })).not.toBeDisabled();
    });

    it("saves the exact boundary text into word timings", async () => {
      const line = setupLine();
      const screen = await render(<TransliterationAlignmentModal line={line} field="words" onClose={() => {}} />);
      await screen.getByRole("button", { name: "Save", exact: true }).click();
      const saved = useProjectStore.getState().lines[0];
      expect(readingWords(saved)[0].transliteration).toBe("ga");
      expect(readingWords(saved)[1].transliteration).toBe("na");
      expect(saved.languages?.transliteration?.main.alignmentStatus).toBe("confirmed");
    });

    it("regression: saves as one undo step", async () => {
      const line = setupLine();
      useProjectStore.getState().clearHistory();
      const screen = await render(<TransliterationAlignmentModal line={line} field="words" onClose={() => {}} />);
      await screen.getByRole("button", { name: "Save", exact: true }).click();

      expect(useProjectStore.getState().isDirtySinceHistory).toBe(false);
      useProjectStore.getState().undo();
      expect(readingWords(useProjectStore.getState().lines[0])[0]?.transliteration).toBeUndefined();
    });

    it("regression: leaves the readings of another instance sharing timing alone", async () => {
      const line = { ...setupLine(), groupId: "g1", instanceIdx: 0, templateLineIdx: 0 };
      const repeat: LyricLine = legacyLine({
        id: "l2",
        agentId: "v1",
        text: lineText(line, getSplitCharacter()),
        transliteration: legacyLanguages(line.languages).transliteration,
        groupId: "g1",
        instanceIdx: 1,
        templateLineIdx: 0,
        words: [
          { id: "w1", text: "가", sep: "", begin: 10, end: 10.5, transliteration: "gan", joinsNext: true },
          { id: "w2", text: "나", sep: "", begin: 10.5, end: 11, transliteration: "a", joinsNext: false },
        ],
      });
      useProjectStore.setState({ lines: [line, repeat], groups: [createGroup({ id: "g1", sharesTiming: true })] });
      const screen = await render(<TransliterationAlignmentModal line={line} field="words" onClose={() => {}} />);
      await screen.getByRole("button", { name: "Save", exact: true }).click();

      expect(readingWords(useProjectStore.getState().lines[0])[0].transliteration).toBe("ga");
      expect(readingWords(useProjectStore.getState().lines[1]).map((word) => word.transliteration)).toEqual([
        "gan",
        "a",
      ]);
    });
  });

  describe("edge cases", () => {
    it("needs no split point for a single-syllable word", async () => {
      const line = setupLine({
        text: "가",
        words: [{ id: "w3", text: "가", sep: "", begin: 0, end: 1, joinsNext: false }],
        transliterationText: "ga",
      });
      const screen = await render(<TransliterationAlignmentModal line={line} field="words" onClose={() => {}} />);
      const save = screen.getByRole("button", { name: "Save", exact: true });
      await expect.element(save).toBeEnabled();
      await screen.getByRole("button", { name: "Transliteration split point 1" }).click();
      await expect.element(save).toBeDisabled();
      await expect.element(screen.getByText("Pick 0 split points (1 so far).")).toBeInTheDocument();
    });

    it("renders nothing without a transliteration track", async () => {
      const line = setupLine({ withTransliteration: false });
      const screen = await render(<TransliterationAlignmentModal line={line} field="words" onClose={() => {}} />);
      expect(screen.container.textContent).toBe("");
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    it("treats a literal dash as a letter with split points on both sides", async () => {
      const line = setupLine({
        text: "to-do",
        words: [
          { id: "w4", text: "to-", sep: "", begin: 0, end: 0.5, joinsNext: true },
          { id: "w5", text: "do", sep: "", begin: 0.5, end: 1, joinsNext: false },
        ],
        language: "en-Latn",
        transliterationText: "to-do",
      });
      const screen = await render(<TransliterationAlignmentModal line={line} field="words" onClose={() => {}} />);
      await expect.element(screen.getByRole("button", { name: "Transliteration split point 2" })).toBeInTheDocument();
      await expect.element(screen.getByRole("button", { name: "Transliteration split point 3" })).toBeInTheDocument();
      expect(document.querySelector('button[aria-label^="Transliteration dash"]')).toBeNull();
    });

    it("shows a word break separator with its own tooltip in the legend", async () => {
      const line = setupLine({
        text: "abcd",
        words: [
          {
            id: "w6",
            text: "ab",
            sep: "",
            begin: 0,
            end: 0.5,
            transliteration: "ab",
            transliterationJoinerAfter: "  ",
            joinsNext: true,
          },
          { id: "w7", text: "cd", sep: "", begin: 0.5, end: 1, transliteration: "cd", joinsNext: false },
        ],
        language: "en-Latn",
        transliterationText: "ab  cd",
      });
      const screen = await render(<TransliterationAlignmentModal line={line} field="words" onClose={() => {}} />);
      await expect
        .element(screen.getByRole("button", { name: "Transliteration word break 4" }))
        .toHaveAttribute("aria-pressed", "true");
      await screen.getByText("Word break", { exact: true }).hover();
      await expect.element(screen.getByRole("tooltip")).toHaveTextContent("Two spaces between words.");
    });
  });

  describe("invariants", () => {
    it("keeps Save disabled until the picked boundary count matches the required count", async () => {
      const line = setupLine();
      const screen = await render(<TransliterationAlignmentModal line={line} field="words" onClose={() => {}} />);
      const point = screen.getByRole("button", { name: "Transliteration split point 2", exact: true });
      await expect.element(point).toHaveAttribute("aria-pressed", "true");
      await point.click();
      await expect.element(point).toHaveAttribute("aria-pressed", "false");
      await expect.element(screen.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
      await expect.element(screen.getByText("Pick 1 split point (0 so far).")).toBeInTheDocument();
      await point.click();
      await expect.element(point).toHaveAttribute("aria-pressed", "true");
      await expect.element(screen.getByRole("button", { name: "Save", exact: true })).not.toBeDisabled();
    });
  });

  describe("regressions", () => {
    it("clears the source-change warning after saving alignment for the only populated side", async () => {
      const line = setupLine();
      const track = line.languages?.transliteration;
      if (!track) throw new Error("expected a transliteration");
      track.sourceFingerprint = "old-source";
      track.stale = true;
      useProjectStore.getState().restoreLyrics({ lines: [line] });
      const screen = await render(<TransliterationAlignmentModal line={line} field="words" onClose={() => {}} />);
      await screen.getByRole("button", { name: "Save", exact: true }).click();
      const saved = useProjectStore.getState().lines[0];
      expect(saved.languages?.transliteration?.sourceFingerprint).toBe(
        languageSourceFingerprint(getSplitCharacter(), lineText(line, getSplitCharacter())),
      );
      expect(getLanguageReviewTracks(saved, getSplitCharacter())).toEqual([]);
    });

    it("regression: saves per-word transliteration and joiners for a pronunciation break inside one lexical group", async () => {
      const words: LegacyWord[] = [
        {
          id: "w8",
          text: "밤",
          sep: "",
          begin: 0,
          end: 0.5,
          transliteration: "bam",
          transliterationJoinerAfter: " ",
          joinsNext: true,
        },
        {
          id: "w9",
          text: "하",
          sep: "",
          begin: 0.5,
          end: 1,
          transliteration: "ha",
          transliterationJoinerAfter: "  ",
          joinsNext: true,
        },
        { id: "w10", text: "늘", sep: "", begin: 1, end: 1.5, transliteration: "neul", joinsNext: false },
      ];
      const line: LyricLine = legacyLine({
        id: "bam-ha-neul",
        agentId: "v1",
        text: "밤하늘",
        words,
        transliteration: {
          language: "ko-Latn",
          text: "bam ha  neul",
          segments: [],
          origin: "manual",
          sourceFingerprint: languageSourceFingerprint(getSplitCharacter(), "밤하늘"),
        },
      });
      useProjectStore.getState().restoreLyrics({ lines: [line] });
      const screen = await render(<TransliterationAlignmentModal line={line} field="words" onClose={() => {}} />);

      const pronunciationBreak = screen.getByRole("button", {
        name: "Transliteration pronunciation break 4",
        exact: true,
      });
      await expect.element(pronunciationBreak).toHaveAttribute("aria-pressed", "true");
      await pronunciationBreak.click();
      await expect.element(screen.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
      await pronunciationBreak.click();
      await expect.element(pronunciationBreak).toHaveAttribute("aria-pressed", "true");

      await screen.getByRole("button", { name: "Save", exact: true }).click();
      const saved = useProjectStore.getState().lines[0];
      expect(readingWords(saved)).toEqual(words);
    });
  });

  describe("keyboard", () => {
    it("closes on Escape", async () => {
      const onClose = vi.fn();
      const line = setupLine();
      await render(<TransliterationAlignmentModal line={line} field="words" onClose={onClose} />);
      await userEvent.keyboard("{Escape}");
      expect(onClose).toHaveBeenCalled();
    });
  });
});
