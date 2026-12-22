import { toast } from "sonner";
import { composerOrigin, onPreview } from "@/lib/preview-storage/origins";
import { askChoice, FINISH_OPEN_PROMPT_FIRST } from "@/stores/choice-store";

function warnPreviewCopy(origin: string) {
  if (origin !== location.origin)
    toast.warning(`Last opened on ${new URL(origin).host}`, {
      description: "Changes made in this preview may not open in older builds. Your original is unchanged.",
    });
}

function confirmPreviewCopy(previous: unknown): Promise<boolean> {
  const origin = composerOrigin(previous);
  if (!onPreview() || origin === location.origin) return Promise.resolve(true);
  if (origin) {
    warnPreviewCopy(origin);
    return Promise.resolve(true);
  }
  return askChoice({
    title: "Open in a preview build?",
    body: "This project has no recorded source. This preview may save changes that older builds can’t read. Keep the original file so you can go back.",
    busyMessage: FINISH_OPEN_PROMPT_FIRST,
    options: [{ value: "open", label: "Continue", variant: "secondary" }],
  }).then((answer) => answer === "open");
}

function confirmPreviewBundle(projects: readonly { lastOpenedOrigin?: string }[]): Promise<boolean> {
  if (!onPreview() || projects.every((project) => project.lastOpenedOrigin === location.origin))
    return Promise.resolve(true);
  if (projects.every((project) => composerOrigin(project.lastOpenedOrigin))) {
    toast.warning(
      "This backup includes projects last opened on another URL. Keep the original backup for older builds.",
    );
    return Promise.resolve(true);
  }
  return askChoice({
    title: "Restore a backup in a preview build?",
    body: "Some projects came from another site or have no recorded source. Changes on this preview may be unreadable in older versions. Keep the original backup.",
    busyMessage: FINISH_OPEN_PROMPT_FIRST,
    options: [{ value: "restore", label: "Restore", variant: "secondary" }],
  }).then((answer) => answer === "restore");
}

export { confirmPreviewBundle, confirmPreviewCopy, warnPreviewCopy };
