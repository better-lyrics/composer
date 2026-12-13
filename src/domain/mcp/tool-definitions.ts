import { type McpToolDefinition, PROJECT_ID } from "@/domain/mcp/tool-definition";
import { MEDIA_TOOL_DEFINITIONS } from "@/domain/mcp/tool-definitions-media";
import { ROW_TOOL_DEFINITIONS } from "@/domain/mcp/tool-definitions-rows";
import { SYNC_TOOL_DEFINITIONS } from "@/domain/mcp/tool-definitions-sync";

// -- Schema pieces ------------------------------------------------------------

const LANGUAGE_LINES = {
  type: "array",
  minItems: 1,
  items: {
    type: "object",
    required: ["lineId", "text"],
    properties: {
      lineId: { type: "string" },
      text: { type: "string", description: "The line's main lyrics in this language. An empty string clears it." },
      backgroundText: {
        type: "string",
        description: "The line's background vocals in this language. Omit to keep what is there.",
      },
    },
  },
};

// -- Definitions --------------------------------------------------------------

const LYRICS_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: "get_project",
    title: "Get project",
    description:
      "Summarize the open project: song details, lyric language, the syllable split character, which translations and transliteration exist, and how many lines carry a warning in the Languages tab.",
    inputSchema: { type: "object", properties: { projectId: PROJECT_ID } },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_lines",
    title: "Get lines",
    description: [
      "Read lyric lines with their timed syllables, transliteration, translations and warnings.",
      "Each syllable has an id for set_word_timing; each line has timingVersion (pass it back to timing writes), its begin and end, and timingSource:",
      "by-hand, auto-aligned, auto-aligned-then-edited, or agent (your own edits, which still need a person to review them).",
      "timingReviewed indicates explicit approval of the current timing by an eligible agent. A line without word timing lists its syllable slots instead (slots), and a line you flagged has reviewFlag. Read lines again after edit_lines, insert_lines or delete_lines: ids can move.",
      "Each syllable is one timing slot: `text` is the original lyrics in that slot, `transliteration` is the part of the reading Composer shows on it.",
      "The line's transliteration.split says whether that mapping is saved or estimated: an estimated split is Composer's guess, computed on the fly, and an exact one (two-space word breaks matched) carries no warning, so check it anyway when it matters.",
      "Issue codes: transliteration-alignment-needs-review (the reading was split across syllables by estimate; check it and fix it with align_transliteration),",
      "transliteration-does-not-fit-syllables (no split could be estimated), transliteration-source-changed and translation-source-changed:<lang> (the lyrics changed after that text was written; rewrite it).",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        projectId: PROJECT_ID,
        lineIds: { type: "array", items: { type: "string" }, description: "Only these lines." },
        withIssues: { type: "boolean", description: "Only lines that carry a warning." },
        from: { type: "number", description: "Only lines whose timing reaches past this song second." },
        to: { type: "number", description: "Only lines whose timing starts before this song second." },
        offset: { type: "integer", minimum: 0, description: "Skip this many matching lines. Defaults to 0." },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "At most this many lines. Defaults to 50." },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_best_practices",
    title: "Get best practices",
    description: [
      "Composer's house style for lyrics, the rules its Lyric best practices guide shows: what is a line, when to split a word into syllables and where to cut,",
      "how to write repeats and held notes, background vocals and ad-libs, voices, and timing. Read it before you change text, split syllables or time a song, and follow it.",
    ].join(" "),
    inputSchema: { type: "object", properties: { projectId: PROJECT_ID } },
    annotations: { readOnlyHint: true },
  },
  {
    name: "set_project_language",
    title: "Set project language",
    description: [
      "Set the language the lyrics are sung in, like the language field in Composer's Song details.",
      "Auto-align reads it, and new transliterations default to it plus -Latn. Translations are not regenerated.",
      "Unlike the other writes this is not an undo step in Composer; the result includes the previous language so you can set it back.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["language"],
      properties: {
        projectId: PROJECT_ID,
        language: {
          type: "string",
          description: "BCP 47 tag such as ja, ko, zh-Hans or pt-BR. An empty string means auto-detect.",
        },
      },
    },
  },
  {
    name: "set_transliterations",
    title: "Set transliterations",
    description: [
      "Write the romanized reading of lines, as sung. Use two spaces between words of the original lyrics and one space inside a word,",
      "for example `Mizu tamari ni  ashi o  tsukkonde`. Composer then estimates which part of the reading belongs to each timed syllable.",
      "The result lists each line's estimated split; when its alignment is needs-review or unresolved, confirm or correct it with align_transliteration.",
      "One undo step in Composer.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["lines"],
      properties: {
        projectId: PROJECT_ID,
        language: {
          type: "string",
          description:
            "BCP 47 tag with a script, such as ja-Latn. Defaults to the existing one, or the song language plus -Latn.",
        },
        lines: LANGUAGE_LINES,
      },
    },
  },
  {
    name: "set_translations",
    title: "Set translations",
    description: "Write a translation of lines into one language. One undo step in Composer.",
    inputSchema: {
      type: "object",
      required: ["language", "lines"],
      properties: {
        projectId: PROJECT_ID,
        language: { type: "string", description: "BCP 47 tag of the translation, such as en or pt-BR." },
        lines: LANGUAGE_LINES,
      },
    },
  },
  {
    name: "align_transliteration",
    title: "Align transliteration",
    description: [
      "Set which part of a line's transliteration is sung on each timed syllable, like the split points in Composer's Align dialog, and mark the line reviewed.",
      "Give one slice per syllable, in order. The slices must spell the transliteration in order; spaces and dashes between them are ignored.",
      "Example: syllables 水溜りに, 足を, 突っ込ん, で with reading `Mizu tamari ni  ashi o  tsukkonde` take slices",
      '["Mizu tamari ni", "ashi o", "tsukkon", "de"]. Use dryRun to preview. Lines that fail are reported and skipped; the rest are saved as one undo step.',
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["lines"],
      properties: {
        projectId: PROJECT_ID,
        dryRun: { type: "boolean", description: "Check and preview the mapping without saving it." },
        lines: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            required: ["lineId", "slices"],
            properties: {
              lineId: { type: "string" },
              part: {
                type: "string",
                enum: ["main", "background"],
                description: "Main lyrics or background vocals. Defaults to main.",
              },
              slices: { type: "array", items: { type: "string" }, minItems: 1 },
            },
          },
        },
      },
    },
  },
];

const MCP_TOOL_DEFINITIONS: McpToolDefinition[] = [
  ...LYRICS_TOOL_DEFINITIONS,
  ...ROW_TOOL_DEFINITIONS,
  ...SYNC_TOOL_DEFINITIONS,
  ...MEDIA_TOOL_DEFINITIONS,
];

// -- Exports ------------------------------------------------------------------

export { MCP_TOOL_DEFINITIONS };
