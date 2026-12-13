import type { LyricLine } from "@braccato/insync/line";
import { effectiveBounds } from "@braccato/insync/line-bounds";
import { forgetPlayedSpans } from "@/audio/playback-ranges";
import type { LineRuns, RunResult } from "@/domain/alignment/aligned-runs";
import { type AlignerModel, alignerStamp } from "@/domain/alignment/build-tag";
import { fingerprintChanged } from "@/domain/alignment/fingerprint";
import type { AlignedJob } from "@/stores/alignment-jobs";
import { guideTaps } from "@/stores/alignment-plan";
import { useProjectStore } from "@/stores/project";

// -- Functions ----------------------------------------------------------------

/** What each applied job was given, by line and track. */
function runsOf(applied: readonly AlignedJob[], duration: number): Map<string, LineRuns<RunResult>> {
  const ran = new Map<string, LineRuns<RunResult>>();
  for (const { plan, fellBack } of applied) {
    const { begin, end } = guideTaps(plan, duration);
    ran.set(plan.line.id, { ...ran.get(plan.line.id), [plan.track]: { given: [begin, end], fellBack } });
  }
  return ran;
}

/** Marks the lines the applied jobs retimed as auto-aligned, with what the aligner was given for each. */
function recordRealignedLines(
  before: ReadonlyMap<string, LyricLine>,
  model: AlignerModel | null,
  applied: readonly AlignedJob[],
  duration: number,
): string[] {
  const project = useProjectStore.getState();
  const realigned = project.lines.filter((line) => fingerprintChanged(before.get(line.id), line));
  forgetPlayedSpans(realigned.flatMap((line) => effectiveBounds(line) ?? []));
  const ids = realigned.map((line) => line.id);
  project.recordAlignedTimings(ids, model && alignerStamp(__APP_VERSION__, model), runsOf(applied, duration));
  return ids;
}

// -- Exports ------------------------------------------------------------------

export { recordRealignedLines };
