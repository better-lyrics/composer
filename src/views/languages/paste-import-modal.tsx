import { pasteLanguageLines } from "@braccato/insync/commands/languages";
import type { LineLanguage } from "@braccato/insync/language";
import { alignTrackToLine, validateTransliterationAlignment } from "@braccato/insync/language-align";
import { languageSourceFingerprint } from "@braccato/insync/language-fingerprint";
import { lineTranslations, lineTransliteration, withLanguages } from "@braccato/insync/language-line-languages";
import { wholeLineSegments } from "@braccato/insync/language-manual-segments";
import { alignPastedLanguageLines } from "@braccato/insync/language-paste-import";
import type { LyricLine } from "@braccato/insync/line";
import { backgroundText, lineText } from "@braccato/insync/line-text";
import { mainTrack, timedSyllables } from "@braccato/insync/line-track";
import { pluralize } from "@braccato/insync/pluralize";
import { IconAlertTriangle, IconArrowRight, IconCheck, IconFileImport } from "@tabler/icons-react";
import { useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { noteGuideSignal } from "@/lib/guide-signals";
import { useProjectStore } from "@/stores/project";
import { Button } from "@/ui/button";
import { INPUT_STYLES } from "@/ui/input-styles";
import { Modal } from "@/ui/modal";
import { SegmentedControl } from "@/ui/segmented-control";
import { Select } from "@/ui/select";
import { StatusChip } from "@/ui/status-chip";
import { cn } from "@/utils/cn";
import { getSplitCharacter } from "@/utils/split-character";

// -- Interfaces ---------------------------------------------------------------

interface PasteImportModalProps {
  isOpen: boolean;
  initialText: string;
  lines: LyricLine[];
  sourceLanguage?: string;
  languageOptions: ReadonlyArray<readonly [string, string]>;
  defaultTargetLanguage: string;
  defaultKind: "transliteration" | "translation";
  onClose: () => void;
  onImportedTranslation: (language: string) => void;
}

// -- Constants ----------------------------------------------------------------

const KIND_OPTIONS = [
  { value: "transliteration", label: "Transliteration" },
  { value: "translation", label: "Translation" },
] as const;

const STRATEGY_LABEL = {
  preserve: "Blank lines kept",
  compact: "Blank lines dropped",
  manual: "Match lines by hand",
} as const;

// -- Component ----------------------------------------------------------------

const PasteImportModal: React.FC<PasteImportModalProps> = ({
  isOpen,
  initialText,
  lines,
  sourceLanguage,
  languageOptions,
  defaultTargetLanguage,
  defaultKind,
  onClose,
  onImportedTranslation,
}) => {
  const [kind, setKind] = useState<"transliteration" | "translation">(defaultKind);
  const [targetLanguage, setTargetLanguage] = useState(defaultTargetLanguage);
  const [pastedText, setPastedText] = useState(initialText);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const alignment = useMemo(
    () =>
      alignPastedLanguageLines(
        pastedText,
        lines.map((line) => lineText(line, getSplitCharacter())),
      ),
    [lines, pastedText],
  );
  const [manualRows, setManualRows] = useState<string[] | null>(null);
  const mappedLines = manualRows ?? alignment.mappedLines;
  const errors = useMemo(
    () =>
      kind === "transliteration"
        ? lines.map((line, index) =>
            validateTransliterationAlignment(
              lineText(line, getSplitCharacter()),
              mappedLines[index] ?? "",
              timedSyllables(mainTrack(line)),
              lineTransliteration(line)?.main.pieces,
            ),
          )
        : lines.map(() => null),
    [kind, lines, mappedLines],
  );
  const errorCount = errors.filter(Boolean).length;
  const rowErrorIdPrefix = useId();
  const mappedCount = mappedLines.filter((line) => line.trim()).length;
  const languageSelectOptions = languageOptions.map(([value, label]) => ({ value, label }));

  const updateMappedLine = (index: number, value: string) => {
    const next = mappedLines.slice();
    next[index] = value;
    setManualRows(next);
  };

  const importContent = () => {
    if (errorCount > 0 || mappedCount === 0) return;
    const updates: Array<{ id: string; updates: Partial<LyricLine> }> = [];
    lines.forEach((line, index) => {
      const text = mappedLines[index]?.trim();
      if (!text) return;
      const sourceFingerprint = languageSourceFingerprint(
        getSplitCharacter(),
        lineText(line, getSplitCharacter()),
        backgroundText(line, getSplitCharacter()),
      );
      if (kind === "transliteration") {
        const transliteration: LineLanguage = {
          language: `${sourceLanguage || "und"}-Latn`,
          main: { text, segments: wholeLineSegments(lineText(line, getSplitCharacter()), text) },
          origin: "import",
          sourceFingerprint,
        };
        updates.push({ id: line.id, updates: alignTrackToLine(line, transliteration, getSplitCharacter()) });
        return;
      }
      const translations = {
        ...(lineTranslations(line) ?? {}),
        [targetLanguage]: {
          language: targetLanguage,
          main: { text },
          origin: "import",
          sourceFingerprint,
        } satisfies LineLanguage,
      };
      updates.push({ id: line.id, updates: withLanguages(line, { translations }) });
    });
    useProjectStore.getState().commit(pasteLanguageLines(updates));
    noteGuideSignal("languages.paste");
    if (kind === "transliteration") noteGuideSignal("languages.romanize");
    if (kind === "translation") onImportedTranslation(targetLanguage);
    toast.success(`Imported ${pluralize(mappedCount, "line")}`);
    onClose();
  };

  const status = STRATEGY_LABEL[alignment.strategy];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Import pasted lines"
      className="max-w-6xl max-h-[calc(100vh-2rem)]"
      bodyClassName="p-0"
      initialFocusRef={textareaRef}
    >
      <div className="grid h-[min(78vh,48rem)] min-h-0 overflow-y-auto overscroll-none lg:overflow-hidden lg:grid-cols-[minmax(20rem,0.8fr)_minmax(32rem,1.4fr)]">
        <div className="flex min-h-0 flex-col gap-4 p-5 border-b lg:border-b-0 lg:border-r border-(--divider)">
          <div className="flex items-center justify-between gap-3">
            <SegmentedControl aria-label="Import as" value={kind} options={KIND_OPTIONS} onChange={setKind} />
            {kind === "translation" && (
              <Select
                aria-label="Imported translation language"
                value={targetLanguage}
                onChange={setTargetLanguage}
                options={languageSelectOptions}
                className="h-8"
              />
            )}
          </div>
          <label className="flex flex-1 min-h-52 flex-col gap-1.5">
            <span className="text-xs font-medium text-composer-text-secondary select-none">Pasted text</span>
            <textarea
              ref={textareaRef}
              value={pastedText}
              onChange={(event) => {
                setPastedText(event.target.value);
                setManualRows(null);
              }}
              spellCheck={false}
              className={cn(INPUT_STYLES, "flex-1 min-h-52 p-3 font-mono leading-6 resize-none")}
            />
          </label>
          <p className="text-xs text-composer-text-muted text-pretty select-none">
            Blank lines are kept if the counts match. If not, they get dropped.
          </p>
        </div>

        <div className="flex min-w-0 min-h-0 flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-(--divider) select-none">
            <p className="text-sm font-medium">Line mapping</p>
            <StatusChip
              tone={alignment.strategy === "manual" ? "warning" : "positive"}
              icon={alignment.strategy === "manual" ? IconAlertTriangle : IconCheck}
              className="h-6 text-xs"
            >
              {status}
            </StatusChip>
          </div>
          {(alignment.warning || errorCount > 0) && (
            <div
              role="alert"
              className="px-5 py-2 text-xs border-b border-composer-warning/20 bg-composer-warning/10 text-composer-warning select-text"
            >
              {errorCount > 0
                ? `${pluralize(errorCount, "line doesn't", "lines don't")} fit the timing yet.`
                : alignment.warning}
            </div>
          )}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-none">
            {lines.map((line, index) => (
              <div
                key={line.id}
                className="grid grid-cols-[2rem_minmax(0,1fr)_1.25rem_minmax(0,1fr)] items-start gap-2 px-5 py-2 border-b border-(--divider)"
              >
                <span className="pt-2 font-mono text-xs text-composer-text-muted tabular-nums select-none">
                  {index + 1}
                </span>
                <p className="pt-1.5 text-sm leading-5 break-words text-composer-text-secondary select-text">
                  {lineText(line, getSplitCharacter()) || (
                    <span className="italic text-composer-text-muted">Blank line</span>
                  )}
                </p>
                <IconArrowRight aria-hidden="true" className="mt-2.5 size-3.5 text-composer-text-faint" />
                <div>
                  <input
                    aria-label={`Imported line ${index + 1}`}
                    aria-invalid={Boolean(errors[index])}
                    aria-describedby={errors[index] ? `${rowErrorIdPrefix}-${index}` : undefined}
                    value={mappedLines[index] ?? ""}
                    onChange={(event) => updateMappedLine(index, event.target.value)}
                    className={cn(
                      INPUT_STYLES,
                      "w-full",
                      errors[index] && "border-composer-error focus:border-composer-error",
                    )}
                  />
                  {errors[index] && (
                    <p
                      id={`${rowErrorIdPrefix}-${index}`}
                      className="mt-1 text-xs text-composer-error-text select-text cursor-text"
                    >
                      {errors[index]}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-t border-(--divider) select-none">
            <span className="text-xs text-composer-text-muted tabular-nums">
              {mappedCount} of {lines.length} lines ready
            </span>
            <div className="flex gap-2">
              <Button onClick={onClose}>Cancel</Button>
              <Button hasIcon variant="primary" disabled={errorCount > 0 || mappedCount === 0} onClick={importContent}>
                <IconFileImport className="size-4" />
                Import {pluralize(mappedCount, "line")}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};

// -- Exports ------------------------------------------------------------------

export { PasteImportModal };
