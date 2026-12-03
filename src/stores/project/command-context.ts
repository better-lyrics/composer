import type { CommandContext } from "@braccato/insync/commands/command";
import { songEndOrUnbounded } from "@braccato/insync/song-end";
import { useAudioStore } from "@/stores/audio";
import { useSettingsStore } from "@/stores/settings";
import { getSplitCharacter } from "@/utils/split-character";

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
