// -- Types --------------------------------------------------------------------

interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
}

// -- Schema pieces ------------------------------------------------------------

// Row tools commit one command per row and each commit folds the whole project, so a call takes a bounded batch.
const MAX_ROW_BATCH = 50;

const PROJECT_ID = {
  type: "string",
  description:
    "The project to work on, from list_projects. Optional when only one project is open in Composer; required when several are.",
};

const AGENT_KEY = {
  type: "string",
  description: "Your agentKey from identify_agent for this project in this tab.",
};

const SONG_RANGE = {
  from: { type: "number", minimum: 0, description: "Start, in song seconds." },
  to: { type: "number", minimum: 0, description: "End, in song seconds." },
};

const TIMING_VERSION = {
  type: "string",
  description: "The line's timingVersion from get_lines. The write is refused if the line changed since.",
};

// -- Functions ----------------------------------------------------------------

/** A non-empty list of objects, the shape every batch write takes. */
function objectList(
  required: string[],
  properties: Record<string, unknown>,
  maxItems?: number,
): Record<string, unknown> {
  return {
    type: "array",
    minItems: 1,
    ...(maxItems ? { maxItems } : {}),
    items: { type: "object", required, properties },
  };
}

// -- Exports ------------------------------------------------------------------

export type { McpToolDefinition };
export { AGENT_KEY, MAX_ROW_BATCH, objectList, PROJECT_ID, SONG_RANGE, TIMING_VERSION };
