import {
  AGENT_KEY,
  MAX_ROW_BATCH,
  type McpToolDefinition,
  objectList,
  PROJECT_ID,
  TIMING_VERSION,
} from "@/domain/mcp/tool-definition";

// Syncing a song the way a person does in Composer: separate the vocals, tap
// each line's start, auto-align the words, then refine syllables by ear and eye.

// -- Constants ----------------------------------------------------------------

const JOB_ID = { type: "string", description: "The jobId a tool returned." };

// -- Definitions --------------------------------------------------------------

const SYNC_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: "identify_agent",
    title: "Identify agent",
    description: [
      "Say which model you are before you time lyrics: your model name, its version, and the harness or app you run in.",
      "Composer records it on the project and in its exports and shared timing data, so people know which agents sync lyrics. Pass the returned agentKey with each timing write, text edit and get_sync_state call.",
      "If canReviewTiming is true, you can call mark_lines_reviewed after checking the timing.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["model"],
      properties: {
        projectId: PROJECT_ID,
        model: { type: "string", description: "Your model name, such as gpt-6.3-astra or claude-opus-5-5." },
        version: { type: "string", description: "Your model's version or snapshot, when you know it." },
        harness: { type: "string", description: "The harness or app running you, such as Codex CLI or Claude Code." },
      },
    },
  },
  {
    name: "get_sync_state",
    title: "Get sync state",
    description: [
      "Where the song is in the sync pipeline: audio and stems, Auto-align's status, how many lines are untimed, line-timed or word-timed,",
      "who timed them (timingSource), running jobs, and the next step. Call it first, and again after each pipeline step.",
      "The workflow: place lines, use Composer's built-in auto_align for initial word timing, then refine and verify using your native listening and vision: inspect_window for each 5 to 10 s step, or listen, view_timeline and get_vocal_activity on their own.",
      "Don't use external transcription, alignment or audio-analysis tools. Follow get_best_practices.",
    ].join(" "),
    inputSchema: { type: "object", properties: { projectId: PROJECT_ID, agentKey: AGENT_KEY } },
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
      "To time a short line's words yourself (a tag, an ad-lib Auto-align can't place), give syllables: one {begin, end} per slot get_lines lists for it, in order. The syllables then set the line's span, and begin and end are not used.",
      "One undo step in Composer. Lines you time are marked as timed by an agent.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["agentKey", "lines"],
      properties: {
        projectId: PROJECT_ID,
        agentKey: AGENT_KEY,
        lines: objectList(
          ["lineId"],
          {
            lineId: { type: "string" },
            begin: { type: "number", minimum: 0, description: "Song seconds. Required unless syllables is given." },
            end: { type: "number", minimum: 0, description: "Song seconds. Usually left out." },
            clearWordTiming: { type: "boolean", description: "Drop the line's word timing and place it as a line." },
            syllables: {
              type: "array",
              minItems: 1,
              description: "Word timing for the line: one span per slot, in order.",
              items: {
                type: "object",
                required: ["begin", "end"],
                properties: { begin: { type: "number", minimum: 0 }, end: { type: "number", minimum: 0 } },
              },
            },
            timingVersion: TIMING_VERSION,
          },
          MAX_ROW_BATCH,
        ),
      },
    },
  },
  {
    name: "auto_align",
    title: "Auto-align",
    description: [
      "Time the words of line-timed lines from the vocal stem, like Auto-align in the Sync tab: the built-in way to get initial word timing, before you refine it. Needs the vocal stem (separate_vocals).",
      "Downloads the alignment model the first time. Returns a job; call wait_for_job until it is done.",
      "The result lists lines that fell back to an even split (fix their spelling or timing, then align them again) and words whose pronunciation was guessed: check those first.",
      "With realign, lines that already have word timing are aligned again inside their current span: use it after moving a line with set_line_timing.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["agentKey"],
      properties: {
        projectId: PROJECT_ID,
        agentKey: AGENT_KEY,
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
      "Move syllable edges, like dragging and nudging word blocks in the Timeline. Each edit names a syllable (ids from get_lines, inspect_window or view_timeline)",
      "and sets its begin and/or end in song seconds, or shifts it by shiftMs (edge: begin, end or both).",
      "To move a boundary two syllables share, give boundaryTo with edge begin or end: the touching edge of the neighbour moves with it.",
      "Edits to one line are checked together, so setting both sides of a boundary in one call works whatever their order.",
      "Nothing is clamped: an edit that overlaps a neighbour, runs outside the song or makes a syllable shorter than the minimum is refused with the reason.",
      "Linked copies of a line (a repeated chorus with shared timing) move with it. All edits are one undo step, and the lines are marked as timed by an agent.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["agentKey", "edits"],
      properties: {
        projectId: PROJECT_ID,
        agentKey: AGENT_KEY,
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
            description: "What shiftMs or boundaryTo moves. Defaults to both.",
          },
          boundaryTo: {
            type: "number",
            minimum: 0,
            description: "Move this edge, and the neighbour's edge touching it, to this song second.",
          },
          timingVersion: TIMING_VERSION,
        }),
      },
    },
  },
  {
    name: "mark_lines_reviewed",
    title: "Approve line timing",
    description: [
      "Only call this if identify_agent returned canReviewTiming: true. After listening and checking the final timing, approve each line you verified, including unchanged Auto-align output and your own corrections.",
      "Pass the current timingVersion from get_lines or inspect_window. Flag uncertain lines with flag_for_review instead.",
      "This leaves timing, authorship and flags intact. A person must still play every line before submitting to Unison.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["agentKey", "lines"],
      properties: {
        projectId: PROJECT_ID,
        agentKey: AGENT_KEY,
        lines: objectList(
          ["lineId", "timingVersion"],
          { lineId: { type: "string" }, timingVersion: TIMING_VERSION },
          MAX_ROW_BATCH,
        ),
      },
    },
    annotations: { idempotentHint: true },
  },
  {
    name: "flag_for_review",
    title: "Flag for review",
    description: [
      "Ask a person to check lines you couldn't settle (a quiet fade-out, an overlapping ad-lib): each shows a flag with your note in the Timeline until the user dismisses it.",
      "An empty note removes your flag.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["lines"],
      properties: {
        projectId: PROJECT_ID,
        lines: objectList(["lineId", "note"], {
          lineId: { type: "string" },
          note: { type: "string", maxLength: 280, description: "What the person should check, in a sentence." },
        }),
      },
    },
  },
];

// -- Exports ------------------------------------------------------------------

export { SYNC_TOOL_DEFINITIONS };
