import { songEndOrUnbounded } from "@braccato/insync/song-end";
import { requiredNumber, type ToolArgs, ToolInputError } from "@/domain/mcp/tool-args";
import { useAudioStore } from "@/stores/audio";

// -- Functions ----------------------------------------------------------------

/** The from/to song seconds a media tool reads, inside the song and at most `maxSeconds` long. */
function clipRange(args: ToolArgs, maxSeconds: number): { from: number; to: number } {
  const end = songEndOrUnbounded(useAudioStore.getState().duration);
  const from = requiredNumber(args, "from", 0, end);
  const to = Math.min(requiredNumber(args, "to", 0, Number.POSITIVE_INFINITY), end);
  if (to <= from) throw new ToolInputError("to must come after from, inside the song.");
  if (to - from > maxSeconds) throw new ToolInputError(`Ask for at most ${maxSeconds} seconds at a time.`);
  return { from, to };
}

// -- Exports ------------------------------------------------------------------

export { clipRange };
