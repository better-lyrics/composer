import { type ToolArgs, ToolInputError, toolArgs } from "@/domain/mcp/tool-args";
import { identifyAgent } from "@/lib/mcp/agent-identity";
import { alignTransliteration } from "@/lib/mcp/alignment-tool";
import { getBestPractices } from "@/lib/mcp/best-practices-tool";
import { editLyricLines } from "@/lib/mcp/edit-tool";
import { inspectWindow } from "@/lib/mcp/inspect-window-tool";
import { setTranslations, setTransliterations } from "@/lib/mcp/language-tools";
import { deleteLines, insertLines } from "@/lib/mcp/line-rows-tool";
import { listen } from "@/lib/mcp/listen-tool";
import { autoAlign, separateVocals } from "@/lib/mcp/pipeline-tools";
import { setProjectLanguage } from "@/lib/mcp/project-tool";
import { getLines, getProject } from "@/lib/mcp/read-tools";
import { flagForReview, markLinesReviewed } from "@/lib/mcp/review-flag-tool";
import { setSinger } from "@/lib/mcp/singer-tool";
import { getSyncState } from "@/lib/mcp/sync-state-tool";
import { setLineTiming, setWordTiming } from "@/lib/mcp/timing-tools";
import { MediaResult, type ToolContent, textContent } from "@/lib/mcp/tool-content";
import { cancelJob, waitForJob } from "@/lib/mcp/tool-jobs";
import { viewTimeline } from "@/lib/mcp/view-timeline-tool";
import { getVocalActivity } from "@/lib/mcp/vocal-activity-tool";

// -- Types --------------------------------------------------------------------

interface ToolCallResult {
  content: ToolContent[];
  isError?: boolean;
}

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[McpBridge]";

const TOOL_HANDLERS: Record<string, (args: ToolArgs) => unknown> = {
  get_project: getProject,
  get_lines: getLines,
  get_best_practices: getBestPractices,
  set_project_language: setProjectLanguage,
  edit_lines: editLyricLines,
  insert_lines: insertLines,
  delete_lines: deleteLines,
  set_singer: setSinger,
  set_transliterations: setTransliterations,
  set_translations: setTranslations,
  align_transliteration: alignTransliteration,
  identify_agent: identifyAgent,
  get_sync_state: getSyncState,
  separate_vocals: separateVocals,
  set_line_timing: setLineTiming,
  auto_align: autoAlign,
  wait_for_job: waitForJob,
  cancel_job: cancelJob,
  set_word_timing: setWordTiming,
  listen,
  view_timeline: viewTimeline,
  get_vocal_activity: getVocalActivity,
  inspect_window: inspectWindow,
  mark_lines_reviewed: markLinesReviewed,
  flag_for_review: flagForReview,
};

// -- Helpers ------------------------------------------------------------------

function textResult(value: unknown, isError = false): ToolCallResult {
  return { content: [textContent(value)], ...(isError ? { isError } : {}) };
}

// -- Functions ----------------------------------------------------------------

async function runMcpTool(name: string, rawArgs: unknown): Promise<ToolCallResult> {
  const handler = TOOL_HANDLERS[name];
  if (!handler) return textResult(`Composer has no tool named ${name}. Reload Composer to get the latest tools.`, true);
  try {
    const result = await handler(toolArgs(rawArgs));
    return result instanceof MediaResult ? { content: result.content } : textResult(result);
  } catch (error) {
    if (error instanceof ToolInputError) return textResult(error.message, true);
    console.error(LOG_PREFIX, `tool ${name} failed`, error);
    return textResult(
      `Composer could not run ${name}: ${error instanceof Error ? error.message : String(error)}`,
      true,
    );
  }
}

// -- Exports ------------------------------------------------------------------

export { runMcpTool };
