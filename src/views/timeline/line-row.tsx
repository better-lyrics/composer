import { getAgentColor } from "@braccato/insync/agent-colors";
import { belongsToInstance } from "@braccato/insync/instance-predicates";
import type { LyricLine } from "@braccato/insync/line";
import { drawnPieces, drawnSyllables } from "@braccato/insync/line-drawn-track";
import { mainTrack } from "@braccato/insync/line-track";
import type { WordTiming } from "@braccato/insync/word-timing";
import { memo, useCallback } from "react";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { cn } from "@/utils/cn";
import { getSplitCharacter } from "@/utils/split-character";
import { GutterAgentPicker } from "@/views/timeline/gutter-agent-picker";
import { EmptyBgTrack, EmptyWordTrack } from "@/views/timeline/line-row-empty-tracks";
import { PitchLane } from "@/views/timeline/pitch/pitch-lane";
import { ReviewFlag } from "@/views/timeline/review-flag";
import { useTimelineStore } from "@/views/timeline/timeline-store";
import { useRowResize } from "@/views/timeline/use-row-resize";
import { WordTrack } from "@/views/timeline/word-track";

// -- Types ---------------------------------------------------------------------

type LineWordUpdate = (
  lineId: string,
  wordIndex: number,
  updates: Partial<WordTiming>,
  adjacentIndex?: number,
  adjacentUpdates?: Partial<WordTiming>,
) => void;

interface LineRowProps {
  line: LyricLine;
  lineIndex: number;
  duration: number;
  onUpdateWord: LineWordUpdate;
  onUpdateBgWord: LineWordUpdate;
}

// -- Helpers -------------------------------------------------------------------

type DraggedGroupShift = ReturnType<typeof useTimelineStore.getState>["draggedGroupShift"];

function dragShiftPxFor(line: LyricLine, shift: DraggedGroupShift): number {
  return shift && belongsToInstance(line, shift.groupId, shift.instanceIdx) ? shift.offsetPx : 0;
}

// -- Component -----------------------------------------------------------------

const LineRow: React.FC<LineRowProps> = ({ line, lineIndex, duration, onUpdateWord, onUpdateBgWord }) => {
  const color = getAgentColor(mainTrack(line).agentId);
  const groupColor = useProjectStore((s) => s.groups.find((g) => g.id === line.groupId)?.color);
  const rowHeight = useTimelineStore((s) => s.rowHeights[line.id] ?? s.defaultRowHeight);
  const dragShiftPx = useTimelineStore((s) => dragShiftPxFor(line, s.draggedGroupShift));
  const shiftTransform = dragShiftPx !== 0 ? `translateX(${dragShiftPx}px)` : undefined;
  const { isResizing, startResize, resetHeight } = useRowResize(line.id, rowHeight);
  const lineId = line.id;
  const updateWord = useCallback(
    (wordIndex: number, updates: Partial<WordTiming>, adjacentIndex?: number, adjacentUpdates?: Partial<WordTiming>) =>
      onUpdateWord(lineId, wordIndex, updates, adjacentIndex, adjacentUpdates),
    [onUpdateWord, lineId],
  );
  const updateBgWord = useCallback(
    (wordIndex: number, updates: Partial<WordTiming>, adjacentIndex?: number, adjacentUpdates?: Partial<WordTiming>) =>
      onUpdateBgWord(lineId, wordIndex, updates, adjacentIndex, adjacentUpdates),
    [onUpdateBgWord, lineId],
  );

  const hoveredTrack = useTimelineStore((s) =>
    s.wordDragHover?.lineIndex === lineIndex ? s.wordDragHover.track : null,
  );

  // A line-synced block is drawn by the split character, so a new one redraws the row.
  useSettingsStore((s) => s.splitCharacter);
  const timedMain = drawnSyllables(line, "main", getSplitCharacter());
  const timedBackground = drawnSyllables(line, "bg", getSplitCharacter());
  const mainWords = timedMain.length ? timedMain : null;
  const bgWords = timedBackground.length ? timedBackground : null;

  return (
    <div
      data-timeline-row
      data-row-line={lineIndex}
      data-in-group={groupColor ? "" : undefined}
      className="group/row relative flex"
      style={{ "--agent": color, "--group": groupColor }}
    >
      <div className="line-cell shrink-0 w-12 sticky left-0 z-60">
        <GutterAgentPicker
          lineId={line.id}
          lineIndex={lineIndex}
          agentId={mainTrack(line).agentId}
          numberHeight={rowHeight}
        />
        <ReviewFlag lineId={line.id} />
      </div>

      <div className={cn("flex-1 border-b border-(--divider) relative", mainWords && "overflow-clip")}>
        <div className="absolute inset-0 pointer-events-none" style={{ transform: shiftTransform }}>
          {groupColor && (
            <div
              aria-hidden
              className="absolute inset-0 pointer-events-none z-0"
              style={{ background: groupColor, opacity: 0.04 }}
            />
          )}
        </div>
        <div
          data-line-index={lineIndex}
          data-track="word"
          className={cn("relative", !mainWords && "opacity-50", hoveredTrack === "word" && "bg-composer-accent/10")}
          style={{ transform: shiftTransform }}
        >
          {mainWords && <PitchLane line={line} kind="word" height={rowHeight} color={color} />}
          {mainWords ? (
            <WordTrack
              lineId={line.id}
              lineIndex={lineIndex}
              words={mainWords}
              pieces={drawnPieces(line, "main", getSplitCharacter())}
              color={color}
              trackType="word"
              duration={duration}
              height={rowHeight}
              onUpdateWord={updateWord}
            />
          ) : (
            <EmptyWordTrack line={line} lineIndex={lineIndex} duration={duration} rowHeight={rowHeight} />
          )}
        </div>

        {bgWords ? (
          <div
            data-line-index={lineIndex}
            data-track="bg"
            className={cn(
              "relative shadow-[inset_0_1px_0_var(--divider)]",
              hoveredTrack === "bg"
                ? "bg-composer-accent/10"
                : "bg-[color-mix(in_oklab,var(--color-composer-bg-dark)_35%,transparent)]",
            )}
            style={{ transform: shiftTransform }}
          >
            <PitchLane line={line} kind="bg" height={rowHeight} color={color} />
            <WordTrack
              lineId={line.id}
              lineIndex={lineIndex}
              words={bgWords}
              pieces={drawnPieces(line, "bg", getSplitCharacter())}
              color={color}
              trackType="bg"
              duration={duration}
              height={rowHeight}
              onUpdateWord={updateBgWord}
            />
          </div>
        ) : (
          <EmptyBgTrack line={line} lineIndex={lineIndex} isOver={hoveredTrack === "bg"} />
        )}
      </div>

      <div
        role="separator"
        aria-orientation="horizontal"
        aria-hidden="true"
        className={cn(
          "absolute left-0 right-0 bottom-0 h-1 cursor-ns-resize hover:bg-composer-accent/30 z-10",
          isResizing && "bg-composer-accent/50",
        )}
        onMouseDown={startResize}
        onDoubleClick={resetHeight}
      />
    </div>
  );
};

// -- Exports -------------------------------------------------------------------

const MemoizedLineRow = memo(LineRow);

export type { LineWordUpdate };
export { MemoizedLineRow as LineRow };
