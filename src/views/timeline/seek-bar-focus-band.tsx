import { instanceIndicesOf } from "@braccato/insync/instance-enumerate";
import type { LyricLine } from "@braccato/insync/line";
import type { Bounds } from "@braccato/insync/word-bounds";
import { useMemo } from "react";
import { useIsActiveTab } from "@/hooks/use-is-active-tab";
import { useProjectStore } from "@/stores/project";
import { useEffectiveFocus, useEffectiveFocusGroup } from "@/views/timeline/effective-focus";
import { instanceSpan } from "@/views/timeline/group-focus";
import { shownLoopRegion } from "@/views/timeline/shown-loop-region";
import { useTimelineStore } from "@/views/timeline/timeline-store";
import { useSelectionPlaybackRange } from "@/views/timeline/use-selection-playback-range";

// -- Interfaces ----------------------------------------------------------------

interface SeekBarFocusBandProps {
  duration: number;
}

interface BandProps {
  kind: "heard" | "other";
  span: Bounds;
  duration: number;
  color: string;
}

// -- Constants -----------------------------------------------------------------

const BAND_STRENGTH: Record<BandProps["kind"], number> = { heard: 45, other: 18 };

// -- Functions -----------------------------------------------------------------

function instanceSpans(lines: readonly LyricLine[], groupId: string): { instanceIdx: number; span: Bounds }[] {
  return instanceIndicesOf(lines, groupId).flatMap((instanceIdx) => {
    const span = instanceSpan(lines, groupId, instanceIdx);
    return span ? [{ instanceIdx, span }] : [];
  });
}

// -- Components ----------------------------------------------------------------

const Band: React.FC<BandProps> = ({ kind, span, duration, color }) => {
  const left = (Math.min(span.begin, duration) / duration) * 100;
  const width = (Math.min(span.end, duration) / duration) * 100 - left;
  return (
    <div
      data-seek-bar-focus-band={kind}
      aria-hidden="true"
      className="pointer-events-none absolute -inset-y-0.75 rounded-[3px]"
      style={{
        left: `${left}%`,
        width: `${width}%`,
        background: `color-mix(in srgb, ${color} ${BAND_STRENGTH[kind]}%, transparent)`,
      }}
    />
  );
};

const SeekBarFocusBand: React.FC<SeekBarFocusBandProps> = ({ duration }) => {
  const focus = useEffectiveFocus();
  const group = useEffectiveFocusGroup();
  const lines = useProjectStore((s) => s.lines);
  const onTimeline = useIsActiveTab("timeline");
  const selectionPlayback = useSelectionPlaybackRange();
  const loopRegion = useTimelineStore(shownLoopRegion);
  const spans = useMemo(() => (group ? instanceSpans(lines, group.id) : []), [lines, group]);
  const heard = loopRegion ?? selectionPlayback?.range ?? null;
  if (heard && onTimeline && duration > 0) {
    return <Band kind="heard" span={heard} duration={duration} color="var(--color-composer-accent)" />;
  }
  if (!focus || !group || !onTimeline || duration <= 0) return null;

  return spans.map(({ instanceIdx, span }) => (
    <Band
      key={instanceIdx}
      kind={instanceIdx === focus.hearInstanceIdx ? "heard" : "other"}
      span={span}
      duration={duration}
      color={group.color}
    />
  ));
};

// -- Exports -------------------------------------------------------------------

export { SeekBarFocusBand };
