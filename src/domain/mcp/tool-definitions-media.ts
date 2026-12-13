import { type McpToolDefinition, PROJECT_ID, SONG_RANGE } from "@/domain/mcp/tool-definition";

// What a person sees and hears in the Timeline, for an agent that takes audio
// and images: none of these move the user's playhead or scroll their view.

// -- Constants ----------------------------------------------------------------

const SOURCE = {
  type: "string",
  enum: ["mix", "vocals", "instrumental"],
  description: "Which audio: the song, or a stem from separate_vocals.",
};

const SPEED = { type: "number", enum: [0.5, 0.75, 1], description: "Playback speed. Defaults to 1." };
const WIDTH = { type: "integer", minimum: 400, maximum: 2400, description: "Image width in pixels." };

// -- Definitions --------------------------------------------------------------

const MEDIA_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: "listen",
    title: "Listen",
    description: [
      "Hear part of the song (up to 60 s) as a mono 16 kHz WAV, with a short click wherever the current timing starts a syllable (cues: syllables) or a line (cues: lines):",
      "low clicks start lines, high clicks start the other syllables. A click before the sung syllable means it starts early; after, late.",
      "The reply lists every cue with its song time, syllable id and text. Defaults: source vocals, cues syllables.",
      "Use about 30 s of the mix with cues none to place lines, and 5 to 10 s of vocals with syllable cues to check words.",
      "speed 0.75 or 0.5 slows the clip without changing its pitch, for fast passages; cue clipTime is then in the slowed clip, songTime stays in song seconds.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["from", "to"],
      properties: {
        projectId: PROJECT_ID,
        ...SONG_RANGE,
        source: SOURCE,
        cues: { type: "string", enum: ["none", "lines", "syllables"] },
        speed: SPEED,
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "view_timeline",
    title: "View timeline",
    description: [
      "See part of the Timeline (up to 30 s) as a PNG: a time ruler, the spectrogram (mel scale, voice range), the sung pitch on named note lines,",
      "the waveform, and the lyric and background syllables as numbered blocks. The reply maps pixels to song seconds and lists every block with its id and times.",
      "2 to 6 s windows show syllable edges; 20 to 30 s windows show where lines sit. Defaults: source vocals when separated, width 1600.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["from", "to"],
      properties: {
        projectId: PROJECT_ID,
        ...SONG_RANGE,
        source: SOURCE,
        width: WIDTH,
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_vocal_activity",
    title: "Get vocal activity",
    description: [
      "Exact numbers for up to 30 s of the vocal stem: voiced runs with their notes and pitch contour, detected onsets (where sounds start),",
      "and for each timed syllable how much of it is voiced and how far its begin is from the nearest onset. Place edges on these times rather than on pixels.",
      "Needs the vocal stem. The first call analyses pitch, which may return a job to wait for.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["from", "to"],
      properties: { projectId: PROJECT_ID, ...SONG_RANGE },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "inspect_window",
    title: "Inspect window",
    description: [
      "One refine step in one call, for up to 10 s of the vocal stem: the clip with syllable clicks (as listen, slowed with speed 0.75 or 0.5),",
      "the Timeline image (as view_timeline), the onsets, voiced runs and syllable offsets (as get_vocal_activity),",
      "and each line in the window with its syllables and timingVersion, ready for set_word_timing.",
      "Needs the vocal stem. The first call analyses pitch, which may return a job to wait for.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["from", "to"],
      properties: {
        projectId: PROJECT_ID,
        ...SONG_RANGE,
        speed: SPEED,
        width: WIDTH,
      },
    },
    annotations: { readOnlyHint: true },
  },
];

// -- Exports ------------------------------------------------------------------

export { MEDIA_TOOL_DEFINITIONS };
