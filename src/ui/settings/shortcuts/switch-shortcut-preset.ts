import { pluralize, pluralWord } from "@braccato/insync/pluralize";
import { toast } from "sonner";
import type { GuideSignal } from "@/domain/guide/model";
import { noteGuideSignal } from "@/lib/guide-signals";
import { askChoice, FINISH_OPEN_PROMPT_FIRST } from "@/stores/choice-store";
import { useConfirmStore } from "@/stores/confirm-store";
import { bindingToKeys, getShortcutDescription, useShortcutBindingsStore } from "@/stores/shortcut-bindings";
import { clashingOverrides, overridesAfterSwitch } from "@/stores/shortcut-preset-switch";
import { presetBinding, type ShortcutPresetId, shortcutPreset } from "@/stores/shortcut-presets";
import { getShortcutById, type ShortcutBinding } from "@/stores/shortcut-registry";
import { formatShortcut } from "@/utils/format-key";

// -- Constants -----------------------------------------------------------------

const PRESET_SIGNALS: Partial<Record<ShortcutPresetId, GuideSignal>> = {
  amll: "shortcuts.presetAmll",
  osu: "shortcuts.presetOsu",
};

// -- Helpers -------------------------------------------------------------------

function keysText(binding: ShortcutBinding): string {
  return formatShortcut(bindingToKeys(binding));
}

function clashSentence(target: ShortcutPresetId, id: string, override: ShortcutBinding): string {
  const action = getShortcutDescription(id);
  const presetKey = presetBinding(target, id) ?? getShortcutById(id)?.defaultBinding ?? { key: "" };
  return `Your ${keysText(override)} key for ${action} clashes with ${shortcutPreset(target).name}, so ${action} goes back to ${keysText(presetKey)}.`;
}

function switchPromptBody(target: ShortcutPresetId, overrides: Record<string, ShortcutBinding>): string {
  const { name } = shortcutPreset(target);
  const clashes = clashingOverrides(target, overrides).map((id) => clashSentence(target, id, overrides[id]));
  const count = Object.keys(overrides).length;
  const intro = `You changed ${pluralize(count, "key")}. Keep ${pluralWord(count, "it", "them")} on top of ${name}, or use ${name} as it comes?`;
  return [intro, ...clashes].join(" ");
}

// Undo writes back the preset and keys that were in place before this write.
function applyShortcutsWithUndo(
  preset: ShortcutPresetId,
  overrides: Record<string, ShortcutBinding>,
  title: string,
  description?: string,
): void {
  const previous = useShortcutBindingsStore.getState();
  const restore = { preset: previous.preset, overrides: previous.overrides };
  previous.setPreset(preset, overrides);
  toast(title, {
    description,
    action: {
      label: "Undo",
      onClick: () => useShortcutBindingsStore.getState().setPreset(restore.preset, restore.overrides),
    },
  });
}

function notePresetSwitch(preset: ShortcutPresetId): void {
  const signal = PRESET_SIGNALS[preset];
  if (signal) noteGuideSignal(signal);
}

async function switchShortcutPreset(target: ShortcutPresetId): Promise<void> {
  const { preset, overrides } = useShortcutBindingsStore.getState();
  if (target === preset) return;
  const { name } = shortcutPreset(target);
  if (Object.keys(overrides).length === 0) {
    applyShortcutsWithUndo(target, {}, `Using ${name}`);
    notePresetSwitch(target);
    return;
  }
  const answer = await askChoice({
    title: `Switch to ${name}?`,
    body: switchPromptBody(target, overrides),
    busyMessage: FINISH_OPEN_PROMPT_FIRST,
    options: [
      { value: "clean", label: `Use ${name} as is`, variant: "secondary" },
      { value: "keep", label: "Keep my changes", variant: "primary" },
    ],
  });
  if (answer === "cancel") return;
  applyShortcutsWithUndo(target, overridesAfterSwitch(target, overrides, answer === "keep"), `Using ${name}`);
  notePresetSwitch(target);
}

async function resetMyShortcutChanges(): Promise<void> {
  const { preset } = useShortcutBindingsStore.getState();
  const presetName = shortcutPreset(preset).name;
  const ok = await useConfirmStore.getState().open({
    title: "Reset your changes?",
    description: `Clear the keys you changed and go back to ${presetName} as it comes.`,
    confirmLabel: "Reset",
    variant: "destructive",
    settingsKey: "confirmResetShortcuts",
  });
  if (ok) applyShortcutsWithUndo(preset, {}, `Back to ${presetName} as it comes`);
}

// -- Exports -------------------------------------------------------------------

export { applyShortcutsWithUndo, resetMyShortcutChanges, switchShortcutPreset };
