import type { LyricLine } from "@braccato/insync/line";
import { effectiveBounds } from "@braccato/insync/line-bounds";
import { forgetPlayedSpans } from "@/audio/playback-ranges";
import { type AlignerModel, alignerStamp } from "@/domain/alignment/build-tag";
import { fingerprintChanged } from "@/domain/alignment/fingerprint";
import { useProjectStore } from "@/stores/project";

// -- Functions ----------------------------------------------------------------

function recordRealignedLines(before: ReadonlyMap<string, LyricLine>, model: AlignerModel | null): void {
  const project = useProjectStore.getState();
  const realigned = project.lines.filter((line) => fingerprintChanged(before.get(line.id), line));
  forgetPlayedSpans(realigned.flatMap((line) => effectiveBounds(line) ?? []));
  project.recordAlignedTimings(
    realigned.map((line) => line.id),
    model && alignerStamp(__APP_VERSION__, model),
  );
}

// -- Exports ------------------------------------------------------------------

export { recordRealignedLines };
