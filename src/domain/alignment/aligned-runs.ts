import type { TimingSpan } from "@/domain/alignment/fingerprint";

// What auto-align was given for each line it timed, kept beside the line's
// alignment fingerprint so a shared payload can tell a bad tap from a bad
// alignment, and which model timed which line.

// -- Types --------------------------------------------------------------------

/** What one run was given for a track, and whether the model placed it. */
interface RunResult {
  /** The span the aligner was told the track is sung in, in seconds: its taps, or what stood in for them. */
  given: TimingSpan;
  /** True when the model couldn't place the track and it was split by character count. */
  fellBack: boolean;
}

/** The run that gave a track the timing its line's fingerprint records. */
interface AlignedRun extends RunResult {
  /** Index into the project's `alignedWith`; null when the aligner had no model to stamp. */
  aligner: number | null;
}

interface LineRuns<Run = AlignedRun> {
  word?: Run;
  bg?: Run;
}

type AlignedRuns = Record<string, LineRuns>;

// -- Functions ----------------------------------------------------------------

function isSpan(value: unknown): value is TimingSpan {
  return Array.isArray(value) && value.length === 2 && value.every((time) => Number.isFinite(time));
}

function readRun(value: unknown): AlignedRun | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { aligner, given, fellBack } = value as Record<string, unknown>;
  if (!isSpan(given) || typeof fellBack !== "boolean") return undefined;
  const stamped = typeof aligner === "number" && Number.isInteger(aligner) && aligner >= 0;
  return { aligner: stamped ? aligner : null, given, fellBack };
}

function readAlignedRuns(value: unknown): AlignedRuns {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const runs: AlignedRuns = {};
  for (const [id, line] of Object.entries(value)) {
    if (typeof line !== "object" || line === null) continue;
    const word = readRun((line as Record<string, unknown>).word);
    const bg = readRun((line as Record<string, unknown>).bg);
    if (word || bg) runs[id] = { ...(word && { word }), ...(bg && { bg }) };
  }
  return runs;
}

/**
 * The runs after auto-align retimed `lineIds`. A track `ran` holds takes the
 * new run; a retimed line with no job of its own took a linked line's timing,
 * so what an earlier run was given no longer describes it.
 */
function withAlignedRuns(
  previous: AlignedRuns,
  lineIds: readonly string[],
  ran: ReadonlyMap<string, LineRuns<RunResult>>,
  aligner: number | null,
): AlignedRuns {
  const retimed = new Set(lineIds);
  const next: AlignedRuns = Object.fromEntries(
    Object.entries(previous).filter(([id]) => !retimed.has(id) || ran.has(id)),
  );
  for (const id of lineIds) {
    const { word, bg } = ran.get(id) ?? {};
    if (!word && !bg) continue;
    next[id] = { ...next[id], ...(word && { word: { ...word, aligner } }), ...(bg && { bg: { ...bg, aligner } }) };
  }
  return next;
}

// -- Exports ------------------------------------------------------------------

export type { AlignedRun, AlignedRuns, LineRuns, RunResult };
export { readAlignedRuns, withAlignedRuns };
