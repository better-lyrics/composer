import type { CommandContext } from "insync/commands/command";
import { useAudioStore } from "@/stores/audio";
import { useSettingsStore } from "@/stores/settings";
import { getSplitCharacter } from "@/utils/split-character";
import { songEndOrUnbounded } from "insync/song-end";

// -- Functions ----------------------------------------------------------------

function commandContext(): CommandContext {
  return {
    splitChar: getSplitCharacter(),
    shareTimingInNewGroups: useSettingsStore.getState().shareTimingInNewGroups,
    backgroundSeparator: useSettingsStore.getState().backgroundSeparator,
    newId: () => crypto.randomUUID(),
    songEnd: songEndOrUnbounded(useAudioStore.getState().duration),
  };
}

// -- Exports ------------------------------------------------------------------

export { commandContext };
