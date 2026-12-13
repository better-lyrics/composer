import { isLineSynced, isWordSynced } from "@braccato/insync/line-predicates";
import { isSyncableLine } from "@braccato/insync/line-sync-progress";
import { timingSource } from "@/domain/alignment/review-state";
import { optionalString, type ToolArgs } from "@/domain/mcp/tool-args";
import { agentIdentity } from "@/lib/mcp/agent-identity";
import { runningJob } from "@/lib/mcp/tool-jobs";
import { requireOpenProject } from "@/lib/mcp/tool-project";
import { isAutoAlignAvailable, useAlignmentStore } from "@/stores/alignment";
import { playableFile, useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { useSeparationStore } from "@/stores/separation";
import { getSplitCharacter } from "@/utils/split-character";

// -- Constants ----------------------------------------------------------------

const JOB_KINDS = ["separate-vocals", "auto-align", "pitch"];

// -- Functions ----------------------------------------------------------------

interface PipelineState {
  audioFile: boolean;
  vocals: boolean;
  untimed: number;
  lineTimed: number;
  running: string[];
  identified: boolean;
}

function nextStep(state: PipelineState): string {
  if (!state.identified) return "Pass your agentKey, or call identify_agent to get one.";
  if (state.running.length > 0) return `Call wait_for_job with jobId ${state.running[0]}.`;
  if (!state.audioFile) return "Ask the user to load the song's audio: listen and view_timeline need it.";
  if (!state.vocals) return "Call separate_vocals: auto-align, pitch and clean listening need the vocal stem.";
  if (state.untimed > 0) return "Listen through the song and place each line's start with set_line_timing.";
  if (state.lineTimed > 0)
    return "Call auto_align, Composer's built-in aligner, to time the words of the line-timed lines.";
  return "Check the song 5 to 10 s at a time by listening and looking yourself (inspect_window gives the cued vocals, the Timeline image and the onsets in one call), and fix syllables with set_word_timing. If identify_agent returned canReviewTiming, call mark_lines_reviewed for each verified line, including those you left unchanged. Flag uncertain lines with flag_for_review. Don't use external transcription, alignment or audio-analysis tools.";
}

// -- Tool ---------------------------------------------------------------------

/** The Sync tab's header and Auto-align panel, as one reading. */
function getSyncState(args: ToolArgs): unknown {
  const projectId = requireOpenProject(optionalString(args, "projectId"));
  const { lines, alignedTimings, agentTimings, agentModels, reviewFlags } = useProjectStore.getState();
  const agent = agentIdentity(args);
  const audio = useAudioStore.getState();
  const separation = useSeparationStore.getState();
  const alignment = useAlignmentStore.getState();
  const counts = { untimed: 0, lineTimed: 0, wordTimed: 0 };
  const sources: Record<string, number> = {};
  for (const line of lines) {
    if (!isSyncableLine(line, getSplitCharacter())) continue;
    if (isWordSynced(line)) counts.wordTimed++;
    else if (isLineSynced(line)) counts.lineTimed++;
    else counts.untimed++;
    if (isWordSynced(line) || isLineSynced(line)) {
      const source = timingSource(line, alignedTimings, agentTimings);
      sources[source] = (sources[source] ?? 0) + 1;
    }
  }
  const audioFile = playableFile(audio.source) !== null;
  const vocals = separation.stemUrls.vocals !== undefined;
  const running = JOB_KINDS.flatMap((kind) => runningJob(kind)?.id ?? []);
  return {
    projectId,
    audio: {
      durationSeconds: Math.round(audio.duration * 1000) / 1000,
      source: audio.source?.type ?? null,
      readable: audioFile,
    },
    stems: {
      vocals: separation.stemOrigins.vocals ?? null,
      instrumental: separation.stemOrigins.instrumental ?? null,
      separation: separation.status,
      separationAvailable: separation.hostingConfigured,
    },
    autoAlign: {
      available: isAutoAlignAvailable(),
      status: alignment.status,
      modelDownloaded: alignment.modelCached,
      ...(alignment.error ? { lastError: alignment.error.message } : {}),
    },
    lines: {
      total: lines.length,
      ...counts,
      timingSource: sources,
      flaggedForReview: lines.filter((line) => reviewFlags[line.id]).length,
    },
    runningJobs: running,
    agent,
    agentsThatTimedThisProject: agentModels,
    next: nextStep({
      audioFile,
      vocals,
      untimed: counts.untimed,
      lineTimed: counts.lineTimed,
      running,
      identified: agent !== null,
    }),
  };
}

// -- Exports ------------------------------------------------------------------

export { getSyncState };
