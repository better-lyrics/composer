import { hasMainLyrics, isLineSynced, isWordSynced } from "@braccato/insync/line-predicates";
import { pluralize } from "@braccato/insync/pluralize";
import { languageName } from "@braccato/insync/project-language";
import {
  IconCheck,
  IconLanguage,
  IconMicrophone2,
  IconRefresh,
  IconTimelineEventText,
  IconWand,
} from "@tabler/icons-react";
import { useMemo } from "react";
import { VOCAL_MODEL_APPROX_BYTES } from "@/audio/separation/model-registry";
import { coverageSummary, coversLanguage } from "@/domain/alignment/language";
import { useSelectedAlignmentModel } from "@/hooks/useAlignmentModels";
import { useSongLanguage } from "@/hooks/useSongLanguage";
import { noteGuideSignal } from "@/lib/guide-signals";
import { useAlignmentStore } from "@/stores/alignment";
import { countAlignableLines } from "@/stores/alignment-plan";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { useSettingsStore } from "@/stores/settings";
import { useUIStore } from "@/stores/ui";
import { ModelTermsInfo } from "@/ui/model-terms-info";
import { PopActions, PopButton, PopGroup, PopHead, PopRow, PopText } from "@/ui/pop-layout";
import { StatusChip } from "@/ui/status-chip";
import { formatWholeMegabytes } from "@/utils/format-file-size";
import { percent } from "@/utils/percent";
import { getSplitCharacter } from "@/utils/split-character";

// -- Interfaces ----------------------------------------------------------------

interface LineCounts {
  lineTimed: number;
  wordTimed: number;
  untimed: number;
}

// -- Helpers -------------------------------------------------------------------

const switchToLineMode = () => {
  useProjectStore.getState().setGranularity("line");
  noteGuideSignal("sync.granularity");
};

// -- Components ----------------------------------------------------------------

const LineTimingRow: React.FC<{ counts: LineCounts }> = ({ counts }) => {
  const granularity = useProjectStore((s) => s.granularity);
  const timed = counts.lineTimed + counts.wordTimed;
  const total = timed + counts.untimed;
  if (timed === 0) {
    return (
      <PopRow label="Line timing" icon={IconTimelineEventText} hint="Tap each line's start and end. Rough is fine.">
        {granularity === "word" && <PopButton onClick={switchToLineMode}>Line mode</PopButton>}
      </PopRow>
    );
  }
  const hint = counts.untimed > 0 ? `${pluralize(timed, "line")} timed, ${counts.untimed} not yet` : "All lines timed";
  return (
    <PopRow label="Line timing" icon={IconTimelineEventText} hint={hint}>
      <StatusChip tone="positive" icon={IconCheck}>
        {timed} / {total}
      </StatusChip>
    </PopRow>
  );
};

const VocalsRow: React.FC = () => {
  const status = useSeparationStore((s) => s.status);
  const progress = useSeparationStore((s) => s.progress);
  const hasVocals = useSeparationStore((s) => !!s.stemUrls.vocals);
  const variant = useSettingsStore((s) => s.vocalModelVariant);
  const separating = status === "downloading" || status === "processing";
  if (hasVocals) {
    return (
      <PopRow label="Separated vocals" icon={IconMicrophone2} hint="Ready">
        <StatusChip tone="positive" icon={IconCheck}>
          Done
        </StatusChip>
      </PopRow>
    );
  }
  const hint = separating
    ? `Separating… ${percent(progress.loaded, progress.total)}%`
    : `Uses the vocal model, ${formatWholeMegabytes(VOCAL_MODEL_APPROX_BYTES[variant])} once.`;
  return (
    <PopRow label="Separated vocals" icon={IconMicrophone2} hint={hint}>
      {!separating && <PopButton onClick={() => void useSeparationStore.getState().separate()}>Separate</PopButton>}
    </PopRow>
  );
};

const ModelLanguageRow: React.FC = () => {
  const song = useSongLanguage();
  const model = useSelectedAlignmentModel();
  if (!song || !model || coversLanguage(model.languages, song)) return null;
  const language = languageName(song);
  return (
    <PopRow
      label={`Model covers ${language}`}
      icon={IconLanguage}
      hint={<span className="text-composer-warning">{`${model.label} doesn't cover ${language}`}</span>}
    >
      <PopButton onClick={() => useUIStore.getState().openSettings({ target: { setting: "alignmentModelId" } })}>
        Change
      </PopButton>
    </PopRow>
  );
};

const SetupIntro: React.FC = () => {
  const modelCached = useAlignmentStore((s) => s.modelCached);
  const sizeBytes = useAlignmentStore((s) => s.modelSizeBytes);
  const song = useSongLanguage();
  const model = useSelectedAlignmentModel();
  const languages = model ? coverageSummary(model.languages, song) : "";
  const coverage = languages ? ` Works for ${languages}.` : "";
  const download = !modelCached && sizeBytes ? ` Downloads ${formatWholeMegabytes(sizeBytes)} on the first run.` : "";
  return (
    <PopText className="mt-1.5">
      Times each word from the separated vocals, guided by your line timing.
      {coverage}
      {download}
    </PopText>
  );
};

// What's still needed before a whole-song run, and the buttons that start one.
const AutoAlignSetup: React.FC<{ run: (realign: boolean) => void }> = ({ run }) => {
  const lines = useProjectStore((s) => s.lines);
  const hasVocals = useSeparationStore((s) => !!s.stemUrls.vocals);
  const counts = useMemo<LineCounts>(() => {
    const { lineTimed, wordTimed } = countAlignableLines(lines);
    const untimed = lines.filter(
      (l) => hasMainLyrics(l, getSplitCharacter()) && !isWordSynced(l) && !isLineSynced(l),
    ).length;
    return { lineTimed, wordTimed, untimed };
  }, [lines]);
  const timed = counts.lineTimed + counts.wordTimed;
  const terms = useSelectedAlignmentModel()?.terms;

  return (
    <>
      <PopHead title="Auto-align words" action={terms && <ModelTermsInfo terms={terms} />} />
      <SetupIntro />
      <PopGroup label="Needs">
        <LineTimingRow counts={counts} />
        <VocalsRow />
        <ModelLanguageRow />
      </PopGroup>
      <PopActions split className="mt-4">
        {counts.wordTimed > 0 ? (
          <PopButton
            variant="ghost"
            icon={IconRefresh}
            disabled={!hasVocals}
            onClick={() => run(true)}
            title="Redo word timing for every timed line, using each line's current span as the guide"
          >
            {`Re-align all ${pluralize(timed, "line")}`}
          </PopButton>
        ) : (
          <span />
        )}
        <PopButton
          variant="primary"
          icon={IconWand}
          disabled={counts.lineTimed === 0 || !hasVocals}
          onClick={() => run(false)}
        >
          {counts.lineTimed > 0 ? `Align ${pluralize(counts.lineTimed, "line")}` : "Align words"}
        </PopButton>
      </PopActions>
    </>
  );
};

// -- Exports -------------------------------------------------------------------

export { AutoAlignSetup };
