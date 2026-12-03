import { lineTransliteration } from "@braccato/insync/language-line-languages";
import { withoutPieces } from "@braccato/insync/language-side-pieces";
import type { LyricLine } from "@braccato/insync/line";
import { isStructurallyEqual } from "@braccato/insync/structural-equal";

// -- Functions ----------------------------------------------------------------

// Pieces are a cache that merges and splits rewrite, so only the reading itself counts as an edit.
function sameTransliteration(a: LyricLine | undefined, b: LyricLine | undefined): boolean {
  const before = a && lineTransliteration(a);
  const after = b && lineTransliteration(b);
  if (before === after) return true;
  return !!before && !!after && isStructurallyEqual(withoutPieces(before), withoutPieces(after));
}

// -- Exports ------------------------------------------------------------------

export { sameTransliteration };
