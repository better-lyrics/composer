import { getAgentColor } from "@braccato/insync/agent-colors";
import { setWordBoundary } from "@braccato/insync/commands/word-timing";
import type { LyricLine } from "@braccato/insync/line";
import { backgroundText } from "@braccato/insync/line-text";
import { mainTrack } from "@braccato/insync/line-track";
import { type ResolvedAddress, resolveAddress, toAddress } from "@braccato/insync/selection-resolve";
import type { BoundaryEdge } from "@braccato/insync/word-boundary";
import type { WordTiming } from "@braccato/insync/word-timing";
import { IconBracketsContainEnd, IconBracketsContainStart, IconLink } from "@tabler/icons-react";
import { useCallback, useMemo } from "react";
import { noteGuideSignal } from "@/lib/guide-signals";
import { livePlaybackTime, useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { getEffectiveKeysArray, useShortcutBindingsStore } from "@/stores/shortcut-bindings";
import { Button } from "@/ui/button";
import { SingerTag } from "@/ui/singer-tag";
import { formatShortcut } from "@/utils/format-key";
import { getSplitCharacter } from "@/utils/split-character";
import { BackgroundTextEditor } from "@/views/timeline/background-text-editor";
import {
  type GroupHighlight,
  type MultiSelectionSummary,
  multiSelectionSummary,
  selectedWordTiming,
  selectionCountLabel,
  selectionGroupHighlight,
} from "@/views/timeline/selection-info";
import { useTimelineDrawnLines } from "@/views/timeline/timeline-drawn-lines";
import { useTimelineStore } from "@/views/timeline/timeline-store";
import { formatTime } from "@/views/timeline/utils";

// -- Components ----------------------------------------------------------------

const GroupBadge: React.FC<{ highlight: GroupHighlight; title: string }> = ({ highlight, title }) => (
  <span
    className="flex items-center gap-1 px-2 h-5 rounded-md text-[11px] font-medium select-none"
    style={{
      background: `color-mix(in srgb, ${highlight.accentColor} 22%, transparent)`,
      color: highlight.accentColor,
    }}
    title={title}
  >
    <IconLink className="size-3" />
    <span className="tabular-nums">{highlight.label}</span>
  </span>
);

const TimeField: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-center gap-1">
    <span className="text-composer-text-muted">{label}</span>
    <span className="font-mono text-composer-text select-text">{value}</span>
  </div>
);

const MultiSelectionInfo: React.FC<{ summary: MultiSelectionSummary; highlight: GroupHighlight | null }> = ({
  summary,
  highlight,
}) => (
  <div className="relative flex items-center gap-6 px-6 h-[54px] border-t border-(--divider) bg-(--pop)">
    {highlight && <GroupBadge highlight={highlight} title="Selected words belong to this linked group" />}
    <span className="text-sm font-medium text-composer-text">
      {selectionCountLabel(summary.wordCount, summary.lineCount)}
    </span>
    <div className="flex items-center gap-4 text-sm">
      <TimeField label="Range:" value={`${formatTime(summary.begin)} - ${formatTime(summary.end)}`} />
      <TimeField label="Span:" value={formatTime(summary.end - summary.begin)} />
    </div>
  </div>
);

interface SingleWordInfoProps {
  selection: ResolvedAddress;
  line: LyricLine;
  item: Pick<WordTiming, "text" | "begin" | "end">;
  highlight: GroupHighlight | null;
  onSetBegin: () => void;
  onSetEnd: () => void;
}

const SingleWordInfo: React.FC<SingleWordInfoProps> = ({ selection, line, item, highlight, onSetBegin, onSetEnd }) => {
  const beginKeys = useShortcutBindingsStore(() => formatShortcut(getEffectiveKeysArray("timeline.setWordBegin")));
  const endKeys = useShortcutBindingsStore(() => formatShortcut(getEffectiveKeysArray("timeline.setWordEnd")));
  return (
    <div className="relative flex items-center gap-6 px-6 py-3 border-t border-(--divider) bg-(--pop)">
      {highlight && <GroupBadge highlight={highlight} title="This word belongs to a linked group" />}
      <SingerTag color={getAgentColor(mainTrack(line).agentId)}>
        {selection.type === "bg" ? `Line ${selection.lineIndex + 1} ・ Background` : `Line ${selection.lineIndex + 1}`}
      </SingerTag>

      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-composer-text">{item.text}</span>
      </div>

      <div className="flex items-center gap-4 text-sm">
        <TimeField label="Begin:" value={formatTime(item.begin)} />
        <TimeField label="End:" value={formatTime(item.end)} />
        <TimeField label="Duration:" value={formatTime(item.end - item.begin)} />
      </div>

      <BackgroundTextEditor lineId={line.id} backgroundText={backgroundText(line, getSplitCharacter())} />

      <div className="flex items-center gap-2 ml-auto">
        <Button variant="secondary" size="sm" hasIcon onClick={onSetBegin} title={`Set begin to cursor (${beginKeys})`}>
          <IconBracketsContainStart className="size-3.5" />
          <span>Set Begin</span>
        </Button>
        <Button variant="secondary" size="sm" hasIcon onClick={onSetEnd} title={`Set end to cursor (${endKeys})`}>
          <IconBracketsContainEnd className="size-3.5" />
          <span>Set End</span>
        </Button>
      </div>
    </div>
  );
};

const TimelineInfoPanel: React.FC = () => {
  const rawLines = useProjectStore((s) => s.lines);
  const groups = useProjectStore((s) => s.groups);
  const duration = useAudioStore((s) => s.duration);
  const selectedWords = useTimelineStore((s) => s.selectedWords);
  const lines = useTimelineDrawnLines(rawLines);
  const selectedWord = useMemo(
    () => (selectedWords[0] ? resolveAddress(lines, selectedWords[0], getSplitCharacter()) : null),
    [selectedWords, lines],
  );
  const highlight = useMemo(
    () => selectionGroupHighlight(selectedWords, rawLines, groups),
    [selectedWords, rawLines, groups],
  );
  const summary = useMemo(() => multiSelectionSummary(selectedWords, lines), [selectedWords, lines]);
  const item = useMemo(() => (selectedWord ? selectedWordTiming(selectedWord, lines) : null), [selectedWord, lines]);

  const setSelectedWordBoundary = useCallback(
    (edge: BoundaryEdge) => {
      if (!selectedWord) return;
      const currentTime = livePlaybackTime();
      const settings = useSettingsStore.getState();
      useProjectStore.getState().commit(
        setWordBoundary({
          address: toAddress(selectedWord),
          edge,
          time: currentTime,
          minDuration: settings.minWordDuration,
          rolling: settings.rollingEdit,
          syllablesFollowRolling: settings.syllablesFollowRolling,
          duration,
        }),
      );
      noteGuideSignal("timeline.resize");
    },
    [selectedWord, duration],
  );

  const handleSetBeginToCursor = useCallback(() => setSelectedWordBoundary("begin"), [setSelectedWordBoundary]);
  const handleSetEndToCursor = useCallback(() => setSelectedWordBoundary("end"), [setSelectedWordBoundary]);

  if (summary) return <MultiSelectionInfo summary={summary} highlight={highlight} />;

  const line = selectedWord ? lines[selectedWord.lineIndex] : undefined;
  if (!selectedWord || !item || !line) return null;

  return (
    <SingleWordInfo
      selection={selectedWord}
      line={line}
      item={item}
      highlight={highlight}
      onSetBegin={handleSetBeginToCursor}
      onSetEnd={handleSetEndToCursor}
    />
  );
};

// -- Exports -------------------------------------------------------------------

export { TimelineInfoPanel };
