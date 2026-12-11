import type { WordTrack } from "@braccato/insync/line-track";
import {
  optionalBoolean,
  optionalString,
  optionalStringList,
  type ToolArgs,
  ToolInputError,
} from "@/domain/mcp/tool-args";
import { requireAgentIdentity } from "@/lib/mcp/agent-identity";
import { requireAudioFile } from "@/lib/mcp/clip-audio";
import { jobView, startJob } from "@/lib/mcp/tool-jobs";
import { linesById, requireEditableLines, requireOpenProject } from "@/lib/mcp/tool-project";
import { isAutoAlignAvailable, useAlignmentStore } from "@/stores/alignment";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";

// The Sync tab's two pipeline buttons, run as jobs: Separate vocals, then Auto-align.

// -- Helpers ------------------------------------------------------------------

function isSeparating(): boolean {
  const { status } = useSeparationStore.getState();
  return status === "downloading" || status === "processing";
}

// Resolves once a separation that has started stops: finished, failed, or ended by a song or project change.
function separationEnded(): { ended: Promise<void>; stop: () => void } {
  let stop: () => void = () => {};
  const ended = new Promise<void>((resolve) => {
    let started = isSeparating();
    const unsubscribe = useSeparationStore.subscribe(() => {
      if (isSeparating()) started = true;
      if (isSeparating() || !started) return;
      unsubscribe();
      resolve();
    });
    stop = unsubscribe;
  });
  return { ended, stop };
}

// A separation the user started is never restarted: that would throw away its progress.
async function runSeparation(): Promise<unknown> {
  const { ended, stop } = separationEnded();
  try {
    if (isSeparating()) await ended;
    else await Promise.race([useSeparationStore.getState().separate(), ended]);
  } finally {
    stop();
  }
  const { status, error, stemUrls } = useSeparationStore.getState();
  if (status === "error") throw new Error(error?.message ?? "Vocal separation failed.");
  if (!stemUrls.vocals) throw new Error(`Vocal separation ended (${status}) without a vocal stem.`);
  return { vocals: true, instrumental: stemUrls.instrumental !== undefined };
}

// No targets means every track, background vocals included, so a run without them names every line's lyrics.
function alignTargets(lineIds: readonly string[] | undefined, background: boolean) {
  if (!lineIds && background) return undefined;
  const tracks: WordTrack[] = background ? ["word", "bg"] : ["word"];
  const ids = lineIds ?? useProjectStore.getState().lines.map((line) => line.id);
  return ids.flatMap((lineId) => tracks.map((track) => ({ lineId, track })));
}

// The lines the run applied: auto-align records each one's new fingerprint.
function alignedLineIds(before: Readonly<Record<string, string>>): string[] {
  const { alignedTimings } = useProjectStore.getState();
  return Object.keys(alignedTimings).filter((id) => alignedTimings[id] !== before[id]);
}

async function runAutoAlign(
  targets: ReturnType<typeof alignTargets>,
  realign: boolean,
  agent: string,
): Promise<unknown> {
  const before = useProjectStore.getState().alignedTimings;
  const result = await useAlignmentStore.getState().alignLines(targets, { allowDownload: true, realign });
  if (!result) {
    const error = useAlignmentStore.getState().error;
    if (error?.code === "needs-vocals") throw new Error("Auto-align needs the vocal stem. Call separate_vocals first.");
    throw new Error(error?.message ?? "Auto-align was cancelled.");
  }
  const aligned = alignedLineIds(before);
  if (aligned.length > 0) useProjectStore.getState().recordAgentTimings(aligned, agent);
  return {
    ...result,
    alignedLineIds: aligned,
    next: "Check every line: listen with cues, view_timeline, then fix syllables with set_word_timing.",
  };
}

// -- Tools --------------------------------------------------------------------

function separateVocals(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const separation = useSeparationStore.getState();
  if (!separation.hostingConfigured) throw new ToolInputError("Vocal separation isn't available on this deployment.");
  requireAudioFile();
  if (separation.stemUrls.vocals && !separation.stemsFromOtherModel && !isSeparating()) {
    return { status: "done", result: { vocals: true, instrumental: separation.stemUrls.instrumental !== undefined } };
  }
  const job = startJob("separate-vocals", runSeparation, {
    progress: () => {
      const { status, progress } = useSeparationStore.getState();
      return { status, loaded: progress.loaded, total: progress.total };
    },
    cancel: () => useSeparationStore.getState().cancel(),
  });
  return jobView(job);
}

function autoAlign(args: ToolArgs): unknown {
  requireOpenProject(optionalString(args, "projectId"));
  const lines = requireEditableLines();
  const agent = requireAgentIdentity();
  if (!isAutoAlignAvailable()) throw new ToolInputError("Auto-align isn't available on this deployment.");
  const lineIds = optionalStringList(args, "lineIds");
  if (lineIds) linesById(lines, lineIds);
  const { status } = useAlignmentStore.getState();
  if (status === "running" || status === "downloading") {
    throw new ToolInputError("Auto-align is already running in Composer. Wait for it, then call get_sync_state.");
  }
  const targets = alignTargets(lineIds, args.background !== false);
  const realign = optionalBoolean(args, "realign");
  const job = startJob("auto-align", () => runAutoAlign(targets, realign, agent), {
    progress: () => {
      const { status: phase, progress } = useAlignmentStore.getState();
      return { phase, done: progress.done, total: progress.total };
    },
    cancel: () => useAlignmentStore.getState().cancel(),
  });
  return jobView(job);
}

// -- Exports ------------------------------------------------------------------

export { autoAlign, separateVocals };
