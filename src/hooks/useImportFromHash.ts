import type { Agent } from "@braccato/insync/agent";
import type { ProjectMetadata } from "@braccato/insync/metadata";
import type { Part } from "@braccato/insync/part";
import type { DocPassthrough } from "@braccato/insync/passthrough";
import { normalizeLoadedMetadata } from "@braccato/insync/project-normalize-metadata";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { hasLyricLines } from "@/domain/project/lyrics-presence";
import { startSongInNewProject } from "@/lib/open-project";
import { getPersistenceSettled, markHashImportSettled } from "@/lib/persistence-settled";
import { isFromNewerComposer, linesFromLink } from "@/lib/saved-project";
import { useProjectStore } from "@/stores/project";
import { hasBootUnisonLyric, IMPORT_HASH_PREFIX } from "@/utils/incoming-link";
import { showNewerLinkToast, showNewProjectToast } from "@/utils/project-toast";

// -- Types --------------------------------------------------------------------

interface ImportPayload {
  metadata: ProjectMetadata;
  agents: Agent[];
  version?: unknown;
  lines: unknown[];
  parts?: Part[];
  passthrough?: DocPassthrough;
  granularity: "line" | "word";
}

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[Composer]";

// -- Helpers ------------------------------------------------------------------

function isValidPayload(value: unknown): value is ImportPayload {
  if (!value || typeof value !== "object") return false;
  const payload = value as Record<string, unknown>;
  return (
    payload.metadata !== null &&
    typeof payload.metadata === "object" &&
    Array.isArray(payload.agents) &&
    Array.isArray(payload.lines) &&
    (payload.granularity === "line" || payload.granularity === "word")
  );
}

function applyImport(payload: ImportPayload, metadata: ProjectMetadata): void {
  useProjectStore.getState().reset();
  const state = useProjectStore.getState();
  state.setMetadata(metadata);
  state.restoreLyrics({
    lines: linesFromLink(payload),
    parts: payload.parts ?? [],
    passthrough: payload.passthrough ?? {},
  });
  state.setGranularity(payload.granularity);
  for (const agent of payload.agents) {
    if (!useProjectStore.getState().agents.some((existing) => existing.id === agent.id)) {
      state.addAgent(agent);
    } else {
      state.updateAgent(agent.id, agent);
    }
  }
  state.markSongDetailsImported();
}

function clearImportHash(): void {
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
}

async function importInNewProject(payload: ImportPayload, metadata: ProjectMetadata): Promise<boolean> {
  const started = await startSongInNewProject(metadata.title, (song) => {
    applyImport(payload, metadata);
    return song;
  });
  if (!started) return false;
  showNewProjectToast(metadata.title, started.previousTitle, started.previousId, started.newId);
  return true;
}

// -- Hook ---------------------------------------------------------------------

function useImportFromHash(): void {
  const [unisonLyricLink] = useState(hasBootUnisonLyric);

  useEffect(() => {
    if (typeof window === "undefined") {
      markHashImportSettled();
      return;
    }
    const { hash } = window.location;
    if (!hash.startsWith(IMPORT_HASH_PREFIX)) {
      markHashImportSettled();
      return;
    }
    if (unisonLyricLink) {
      console.warn(LOG_PREFIX, "skipped the converter result: the link opens a Unison lyric");
      clearImportHash();
      markHashImportSettled();
      return;
    }

    const runImport = async () => {
      try {
        const encoded = hash.slice(IMPORT_HASH_PREFIX.length);
        const decoded = decodeURIComponent(encoded);
        const payload: unknown = JSON.parse(decoded);
        if (typeof payload === "object" && payload !== null && isFromNewerComposer(payload)) {
          console.warn(LOG_PREFIX, "import link was made by a newer version of Composer");
          showNewerLinkToast();
          return;
        }
        if (!isValidPayload(payload)) {
          console.error(LOG_PREFIX, "Invalid import payload structure");
          toast.error("Could not import converter result");
          return;
        }

        if (import.meta.env.DEV) console.log("[Boot] useImportFromHash awaiting settled");
        await getPersistenceSettled();
        if (import.meta.env.DEV) console.log("[Boot] useImportFromHash settled");

        const metadata = normalizeLoadedMetadata(payload.metadata);
        const openedNew =
          hasLyricLines(useProjectStore.getState().lines) && (await importInNewProject(payload, metadata));
        if (!openedNew) {
          applyImport(payload, metadata);
          toast.success("Imported from converter");
        }
        clearImportHash();
      } catch (importError) {
        console.error(LOG_PREFIX, "Failed to import from hash", importError);
        toast.error("Could not import converter result");
      } finally {
        markHashImportSettled();
      }
    };

    void runImport();
  }, [unisonLyricLink]);
}

// -- Exports ------------------------------------------------------------------

export { useImportFromHash };
