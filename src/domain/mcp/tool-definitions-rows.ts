import { AGENT_KEY, MAX_ROW_BATCH, type McpToolDefinition, objectList, PROJECT_ID } from "@/domain/mcp/tool-definition";

// The Edit tab's rows: retyping them, and inserting and deleting them.

// -- Constants ----------------------------------------------------------------

const ROW_TEXT = {
  text: {
    type: "string",
    description:
      "The line's main lyrics, on one line, with the split character (get_project splitCharacter) between syllables.",
  },
  backgroundText: {
    type: "string",
    description: "The line's background vocals. An empty string clears them; leave it out to keep what is there.",
  },
};

const ID_CHANGES =
  "The reply lists lineIdChanges (an id whose row now has another id), newLineIds and removedLineIds: use the new ids from then on.";

// -- Definitions --------------------------------------------------------------

const ROW_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: "edit_lines",
    title: "Edit lyrics",
    description: [
      "Change the text of existing lines, as if the user typed it in Composer's Edit tab: fix typos, swap in official lyrics, split a word into syllables or join it back, or set or clear background vocals.",
      "Split only as get_best_practices says: whole words by default, a split where the singer holds one syllable, cut on the syllable boundary.",
      "Write each line in the same form get_lines returns: spaces between words, and the project's split character (get_project splitCharacter, usually |) between syllables inside a word. Each syllable is one timing slot.",
      "Leave out text to change only backgroundText. Timing is never set here: syllables that still match keep theirs, and added or changed syllables get timing Composer reconciles the same way it does for a person.",
      "A changed line's transliteration and translations then report *-source-changed; rewrite them with set_transliterations and set_translations, then align.",
      "Copies of a linked line given different text keep both, and the ones that now differ leave their link (detachedLineIds in the reply).",
      ID_CHANGES,
      "One undo step in Composer.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["lines"],
      properties: {
        projectId: PROJECT_ID,
        agentKey: AGENT_KEY,
        lines: objectList(["lineId"], { lineId: { type: "string" }, ...ROW_TEXT }, MAX_ROW_BATCH),
      },
    },
  },
  {
    name: "insert_lines",
    title: "Insert lines",
    description: [
      "Add lines next to a line, as Insert line does in Composer, with their lyrics: for lyrics that are sung but missing from the text.",
      "They start without timing. Lines of a linked section (a repeated chorus) can't take new rows next to them here; ask the user.",
      ID_CHANGES,
      "One undo step in Composer.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["anchorLineId", "lines"],
      properties: {
        projectId: PROJECT_ID,
        agentKey: AGENT_KEY,
        anchorLineId: { type: "string", description: "The line the new ones go next to." },
        position: { type: "string", enum: ["above", "below"], description: "Defaults to below." },
        lines: objectList(["text"], ROW_TEXT, MAX_ROW_BATCH),
      },
    },
  },
  {
    name: "delete_lines",
    title: "Delete lines",
    description: [
      "Remove lines, as Delete line does in Composer: for text that is never sung, such as notes or credits imported with the lyrics.",
      "Lines of a linked section (a repeated chorus) are refused; ask the user. One undo step in Composer.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["lineIds"],
      properties: {
        projectId: PROJECT_ID,
        lineIds: { type: "array", minItems: 1, maxItems: MAX_ROW_BATCH, items: { type: "string" } },
      },
    },
    annotations: { destructiveHint: true },
  },
  {
    name: "set_singer",
    title: "Set singer",
    description: [
      "Set who sings lines, as the singer picker in the Timeline gutter does: in a duet, a feature or call-and-response, give each lead line its singer.",
      "Background vocals follow their line's singer. get_project lists the singers and get_lines shows each line's singer.",
      "Pass singerId for one of the project's singers, or newSinger to add one: a person by default, group for a chorus or harmony.",
      "A newSinger whose name the project already has is that singer. One undo step in Composer.",
    ].join(" "),
    inputSchema: {
      type: "object",
      required: ["lineIds"],
      properties: {
        projectId: PROJECT_ID,
        lineIds: { type: "array", minItems: 1, items: { type: "string" } },
        singerId: { type: "string", description: "A singer id from get_project, such as v1." },
        newSinger: {
          type: "object",
          required: ["name"],
          properties: {
            name: { type: "string", description: "The singer's name, as credited." },
            type: { type: "string", enum: ["person", "character", "group", "organization", "other"] },
          },
        },
      },
    },
  },
];

// -- Exports ------------------------------------------------------------------

export { ROW_TOOL_DEFINITIONS };
