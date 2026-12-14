import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { displayArtists, displayTitle } from "@/domain/project/display-title";
import type { ProjectIndexEntry } from "@/domain/project/index-entry";
import { recentProjects } from "@/domain/project/recent-projects";
import { openProject } from "@/lib/open-project";
import { flushPendingSave } from "@/lib/persistence-debounce";
import { storageRequest } from "@/lib/preview-storage/client";
import { MAIN_ORIGIN } from "@/lib/preview-storage/origins";
import { storeSelectedCopy } from "@/lib/preview-storage/projects";
import { warnPreviewCopy } from "@/lib/preview-storage/warning";
import { Button } from "@/ui/button";
import { Modal } from "@/ui/modal";
import { EDITOR_PATH } from "@/utils/app-routes";
import { formatShortDate } from "@/utils/format-relative-time";

const LOG_PREFIX = "[PreviewAccess]";
const PAGE_SIZE = 6;

interface ProjectPickerProps {
  entries: ProjectIndexEntry[];
  busy: boolean;
  openCopy: (entry: ProjectIndexEntry) => void;
}

const ProjectPicker: React.FC<ProjectPickerProps> = ({ entries, busy, openCopy }) => {
  const [query, search] = useState("");
  const [offset, setOffset] = useState(0);
  const [now] = useState(Date.now);
  const projects = recentProjects(entries, { query, limit: offset + PAGE_SIZE + 1, excludeId: undefined });
  if (!entries.length)
    return (
      <p role="status" className="text-sm">
        No projects on main yet.
      </p>
    );
  return (
    <>
      <input
        type="search"
        aria-label="Search projects"
        value={query}
        disabled={busy}
        onChange={(e) => {
          setOffset(0);
          search(e.target.value);
        }}
        placeholder="Search projects"
        className="w-full rounded-lg p-2 bg-(--layer-2) text-sm"
      />
      <div>
        {projects.slice(offset, offset + PAGE_SIZE).map((entry) => (
          <Button
            variant="ghost"
            key={entry.id}
            disabled={busy}
            onClick={() => openCopy(entry)}
            className="w-full h-12 justify-between text-left text-composer-text"
          >
            <span className="min-w-0">
              <span className="block truncate">{displayTitle(entry.title)}</span>
              <span className="block text-xs text-(--muted) truncate">
                {displayArtists(entry.artists)} · {new URL(entry.previewOrigin ?? MAIN_ORIGIN).host}
              </span>
            </span>
            <span className="shrink-0 text-xs text-(--muted)">{formatShortDate(entry.updatedAt, now)}</span>
          </Button>
        ))}
        {(offset > 0 || projects.length > PAGE_SIZE) && (
          <div className="flex justify-between mt-2">
            <Button size="sm" disabled={busy || offset === 0} onClick={() => setOffset(offset - PAGE_SIZE)}>
              Previous
            </Button>
            <Button
              size="sm"
              disabled={busy || projects.length <= offset + PAGE_SIZE}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Next
            </Button>
          </div>
        )}
      </div>
      {!projects.length && (
        <p role="status" className="text-sm">
          No matching projects
        </p>
      )}
    </>
  );
};

const PreviewAccess: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const {
    data: entries,
    isError,
    isPending,
  } = useQuery({
    queryKey: ["preview-storage", "projects"],
    queryFn: ({ signal }) => storageRequest({ kind: "list" }, signal),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  const openCopy = async (entry: ProjectIndexEntry) => {
    setBusy(true);
    setError("");
    try {
      const snapshot = await storageRequest({ kind: "load", id: entry.id });
      if (!snapshot) throw new Error("Project no longer available");
      await flushPendingSave();
      const copy = await storeSelectedCopy(snapshot);
      await openProject(copy);
      navigate(EDITOR_PATH);
      onClose();
      warnPreviewCopy(entry.previewOrigin ?? MAIN_ORIGIN);
    } catch (err) {
      console.error(LOG_PREFIX, "unable to open a copy", err);
      setBusy(false);
      setError("Couldn’t open a copy. The original is unchanged.");
    }
  };
  return (
    <Modal
      isOpen
      title="Open from main"
      onClose={() => {
        if (!busy) onClose();
      }}
      className="max-w-lg"
      bodyClassName="space-y-3"
    >
      <p className="text-sm text-(--label)">
        Open a copy with audio and stems. Preview edits are backed up separately on the main site.
      </p>
      {entries && <ProjectPicker entries={entries} busy={busy} openCopy={openCopy} />}
      {error && <p role="alert">{error}</p>}
      {isError && <p role="alert">Couldn’t load projects from main. Close and try again.</p>}
      {isPending && (
        <p className="text-sm" role="status">
          Loading projects…
        </p>
      )}
      {busy && (
        <p className="text-sm" role="status">
          Opening copy…
        </p>
      )}
    </Modal>
  );
};

export { PreviewAccess };
