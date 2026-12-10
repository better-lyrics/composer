import type { LineUpdate, LyricLine } from "@braccato/insync/line";
import { backgroundText, lineText } from "@braccato/insync/line-text";
import { trackRole } from "@braccato/insync/line-track";
import { withRoleWords } from "@braccato/insync/line-track-writes";
import type { WordTiming } from "@braccato/insync/word-timing";
import { hasCjk } from "@/domain/alignment/cjk";
import { type LineReading, lineReadingFor } from "@/domain/alignment/language";
import { isUnchanged, type PlannedLine } from "@/stores/alignment-plan";
import { getSplitCharacter } from "@/utils/split-character";

// What a run's jobs need read before they start, and how their timing is written back.

// -- Types --------------------------------------------------------------------

/** A job's new word timing. */
interface AlignedJob {
  plan: PlannedLine;
  words: WordTiming[];
  /** True when the model couldn't place the track and the words are an even split. */
  fellBack: boolean;
}

// -- Functions ----------------------------------------------------------------

/**
 * How the run reads the song's scripts, and whether any job needs the kanji
 * dictionary: lyrics or background vocals with Han read as Japanese.
 */
function readingsFor(
  project: { metadata: { language?: string }; lines: readonly LyricLine[] },
  planned: readonly PlannedLine[],
): { reading: LineReading; japanese: boolean } {
  const reading = lineReadingFor(project.metadata.language, project.lines);
  const splitChar = getSplitCharacter();
  const text = (plan: PlannedLine) =>
    plan.track === "bg" ? (backgroundText(plan.line, splitChar) ?? "") : lineText(plan.line, splitChar);
  return { reading, japanese: reading.hanReading === "ja" && planned.some((plan) => hasCjk(text(plan))) };
}

/** The lines the jobs timed, once each. */
function alignedLineCount(jobs: readonly AlignedJob[]): number {
  return new Set(jobs.map((job) => job.plan.line.id)).size;
}

/** The jobs whose timing lands: their line is unchanged since the plan, and the caller keeps them. */
function appliedJobs(
  jobs: readonly AlignedJob[],
  currentById: ReadonlyMap<string, LyricLine>,
  keeps: (planned: PlannedLine, words: readonly WordTiming[]) => boolean = () => true,
): AlignedJob[] {
  return jobs.filter(({ plan, words }) => {
    const current = currentById.get(plan.line.id);
    return current !== undefined && keeps(plan, words) && isUnchanged(current, plan);
  });
}

/**
 * Aligned words land on the line as it is now, from the jobs that apply
 * (`appliedJobs`). One update per line, so its lyrics and background vocals
 * land together.
 */
function alignedUpdates(applied: readonly AlignedJob[], currentById: ReadonlyMap<string, LyricLine>): LineUpdate[] {
  const byId = new Map<string, LyricLine>();
  for (const { plan, words } of applied) {
    const current = byId.get(plan.line.id) ?? currentById.get(plan.line.id);
    if (current) byId.set(plan.line.id, withRoleWords(current, trackRole(plan.track), words));
  }
  return [...byId].map(([id, line]) => ({ id, updates: { tracks: line.tracks } }));
}

// -- Exports ------------------------------------------------------------------

export type { AlignedJob };
export { alignedLineCount, alignedUpdates, appliedJobs, readingsFor };
