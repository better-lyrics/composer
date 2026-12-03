import { pluralize } from "@braccato/insync/pluralize";

// -- Formatting ---------------------------------------------------------------

function formatProjectCount(count: number): string {
  return pluralize(count, "project");
}

// -- Exports ------------------------------------------------------------------

export { formatProjectCount };
