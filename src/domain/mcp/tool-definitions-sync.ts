import { type McpToolDefinition, objectList, PROJECT_ID, TIMING_VERSION } from "@/domain/mcp/tool-definition";

// Syncing a song the way a person does in Composer: separate the vocals, tap
// each line's start, auto-align the words, then refine syllables by ear and eye.

// -- Constants ----------------------------------------------------------------

const JOB_ID = { type: "string", description: "The jobId a tool returned." };

// -- Definitions --------------------------------------------------------------

const SYNC_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: "get_sync_state",
    title: "Get sync state",
    description: [
      "Where the song is in the sync pipeline: audio and stems, Auto-align's status, how many lines are untimed, line-timed or word-timed,",
      "who timed them (timingSource), running jobs, and the next step. Call it first, and again after each pipeline step.",
    ].join(" "),
    inputSchema: { type: "object", properties: { projectId: PROJECT_ID } },
    annotations: { readOnlyHint: true },
  },
  {
    name: "separate_vocals",
    title: "Separate vocals",
    description: [
      "Split the song into a vocal and an instrumental stem, like Separate vocals in the Sync tab. Auto-align, pitch and get_vocal_activity need the vocal stem.",
      "Downloads the separation model the first time. Returns a job; call wait_for_job until it is done.",
    ].join(" "),
    inputSchema: { type: "object", properties: { projectId: PROJECT_ID } },
  },
  {
    name: "set_line_timing",
    title: "Set line timing",
    description: [
      "Place lines on the song, like tapping in the Sync tab's Line mode. Give each line's begin, where its first word starts; a begin up to about 2 s off is fine, Auto-align finds the line around it.",
      "Leave out end, as Line mode does, and the line runs to the next line's begin; give end only for a line followed by a long gap.",
      "A line that already has word timing moves whole, keeping its words' spacing; pass clearWordTiming to place it as a line again before auto_align.",
      "One undo step in Composer. Lines you time are marked as timed by an agent.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["lines"],
      properties: {
        projectId: PROJECT_ID,
        lines: objectList(["lineId", "begin"], {
          lineId: { type: "string" },
          begin: { type: "number", minimum: 0, description: "Song seconds." },
          end: { type: "number", minimum: 0, description: "Song seconds. Usually left out." },
          clearWordTiming: { type: "boolean", description: "Drop the line's word timing and place it as a line." },
          timingVersion: TIMING_VERSION,
        }),
      },
    },
  },
  {
    name: "auto_align",
    title: "Auto-align",
    description: [
      "Time the words of line-timed lines from the vocal stem, like Auto-align in the Sync tab. Needs the vocal stem (separate_vocals).",
      "Downloads the alignment model the first time. Returns a job; call wait_for_job until it is done.",
      "The result lists lines that fell back to an even split (fix their spelling or timing, then align them again) and words whose pronunciation was guessed: check those first.",
      "With realign, lines that already have word timing are aligned again inside their current span: use it after moving a line with set_line_timing.",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        projectId: PROJECT_ID,
        lineIds: { type: "array", items: { type: "string" }, description: "Only these lines. Defaults to every line." },
        realign: { type: "boolean", description: "Also redo lines that already have word timing." },
        background: { type: "boolean", description: "Also align background vocals. Defaults to true." },
      },
    },
  },
  {
    name: "wait_for_job",
    title: "Wait for job",
    description:
      "Wait for a job from separate_vocals, auto_align or pitch analysis, up to timeoutSeconds, and report its status, progress and result.",
    inputSchema: {
      type: "object",
      required: ["jobId"],
      properties: {
        jobId: JOB_ID,
        timeoutSeconds: { type: "number", minimum: 0, maximum: 50, description: "Defaults to 45." },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "cancel_job",
    title: "Cancel job",
    description: "Stop a running job. Work it already saved stays.",
    inputSchema: { type: "object", required: ["jobId"], properties: { jobId: JOB_ID } },
  },
  {
    name: "set_word_timing",
    title: "Set word timing",
    description: [
      "Move syllable edges, like dragging and nudging word blocks in the Timeline. Each edit names a syllable (ids from get_lines or view_timeline)",
      "and sets its begin and/or end in song seconds, or shifts it by shiftMs (edge: begin, end or both).",
      "Edits to one line are checked together, so moving a shared boundary needs both sides: the earlier syllable's end and the later one's begin.",
      "Nothing is clamped: an edit that overlaps a neighbour, runs outside the song or makes a syllable shorter than the minimum is refused with the reason.",
      "Linked copies of a line (a repeated chorus with shared timing) move with it. All edits are one undo step, and the lines are marked as timed by an agent.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["edits"],
      properties: {
        projectId: PROJECT_ID,
        edits: objectList(["lineId", "syllableId"], {
          lineId: { type: "string" },
          syllableId: { type: "string" },
          part: { type: "string", enum: ["main", "background"], description: "Defaults to main." },
          begin: { type: "number", minimum: 0 },
          end: { type: "number", minimum: 0 },
          shiftMs: { type: "number", description: "Move by this many milliseconds; negative is earlier." },
          edge: {
            type: "string",
            enum: ["begin", "end", "both"],
            description: "What shiftMs moves. Defaults to both.",
          },
          timingVersion: TIMING_VERSION,
        }),
      },
    },
  },
];

// -- Exports ------------------------------------------------------------------

export { SYNC_TOOL_DEFINITIONS };
