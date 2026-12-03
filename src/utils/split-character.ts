import { withoutSplitCharacter } from "@braccato/insync/split-character-text";
import { useSettingsStore } from "@/stores/settings";

// -- Functions ----------------------------------------------------------------

function getSplitCharacter(): string {
  return useSettingsStore.getState().splitCharacter;
}

function stripSplitCharacter(text: string): string {
  return withoutSplitCharacter(text, getSplitCharacter());
}

// -- Exports ------------------------------------------------------------------

export { getSplitCharacter, stripSplitCharacter };
