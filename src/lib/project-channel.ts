import { nanoid } from "nanoid";

// -- Types --------------------------------------------------------------------

interface ProjectsDeletedMessage {
  type: "projects-deleted";
  ids: string[];
  sender: string;
}

interface ProjectWriteMessage {
  type: "project-write";
  sender: string;
}

type ProjectMessage = ProjectsDeletedMessage | ProjectWriteMessage;

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[ProjectChannel]";
const PROJECT_CHANNEL_NAME = "ttml-composer-projects";
const TAB_ID = nanoid();

// -- Module state -------------------------------------------------------------

let senderChannel: BroadcastChannel | null = null;

// -- Helpers ------------------------------------------------------------------

function isProjectMessage(value: unknown): value is ProjectMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as Partial<ProjectMessage>;
  if (typeof message.sender !== "string") return false;
  return (
    message.type === "project-write" ||
    (message.type === "projects-deleted" &&
      Array.isArray(message.ids) &&
      message.ids.every((id) => typeof id === "string"))
  );
}

function broadcast(message: ProjectMessage | "preview-backup"): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    senderChannel ??= new BroadcastChannel(PROJECT_CHANNEL_NAME);
    senderChannel.postMessage(message);
  } catch (error) {
    console.warn(LOG_PREFIX, "Could not notify other tabs of a committed change", error);
  }
}

// -- Public API ---------------------------------------------------------------

function announceProjectsDeleted(ids: readonly string[]): void {
  if (ids.length) broadcast({ type: "projects-deleted", ids: [...ids], sender: TAB_ID });
}

function announcePreviewBackup(): void {
  broadcast("preview-backup");
}

function announceProjectWrite(): void {
  broadcast({ type: "project-write", sender: TAB_ID });
}

function subscribeProjectChanges(onDeleted: (ids: string[]) => void, onWrite?: () => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(PROJECT_CHANNEL_NAME);
  channel.onmessage = (event: MessageEvent<unknown>) => {
    const message = event.data;
    if (message === "preview-backup") return onWrite?.();
    if (!isProjectMessage(message) || message.sender === TAB_ID) return;
    if (message.type === "project-write") onWrite?.();
    else onDeleted(message.ids);
  };
  return () => channel.close();
}

function subscribeProjectsDeleted(listener: (ids: string[]) => void): () => void {
  return subscribeProjectChanges(listener);
}

// -- Exports ------------------------------------------------------------------

export {
  announcePreviewBackup,
  announceProjectsDeleted,
  announceProjectWrite,
  PROJECT_CHANNEL_NAME,
  subscribeProjectChanges,
  subscribeProjectsDeleted,
};
