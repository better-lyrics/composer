import { MAIN_ORIGIN } from "@/lib/preview-storage/origins";
import { announceProjectWrite } from "@/lib/project-channel";

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[ProjectIndexChanges]";

// -- Module state ---------------------------------------------------------------

type Listener = (id?: string, mediaChanged?: boolean) => void;
const listeners = new Set<Listener>();

// -- Public API ---------------------------------------------------------------

function notifyProjectIndexChanged(id?: string, mediaChanged = false): void {
  // View-only patches have no id. Deletions already send their own message.
  if (id && globalThis.location?.origin === MAIN_ORIGIN) announceProjectWrite();
  for (const listener of listeners) {
    try {
      listener(id, mediaChanged);
    } catch (error) {
      console.error(LOG_PREFIX, "an index change listener failed", error);
    }
  }
}

function subscribeProjectIndexChanges(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// -- Exports ------------------------------------------------------------------

export { notifyProjectIndexChanged, subscribeProjectIndexChanges };
