import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { storedAudioBytesTotal } from "@/domain/project/audio-status";
import type { ProjectIndexEntry } from "@/domain/project/index-entry";
import {
  filterCounts,
  type LibraryFilter,
  type LibraryOrder,
  libraryProjects,
  resumeProject,
  shownLibraryFilter,
  shownLibraryOrder,
} from "@/domain/project/library-view";
import { isUnisonSort } from "@/domain/unison/library-sort";
import { LinkedLyricVideos } from "@/hooks/unison/useProjectArtSrc";
import { useAvailableProjects } from "@/hooks/useAvailableProjects";
import { useLastPresent } from "@/hooks/useLastPresent";
import { createProject } from "@/lib/open-project";
import { onPreview } from "@/lib/preview-storage/origins";
import { useSettingsStore } from "@/stores/settings";
import type { MenuAnchor } from "@/ui/menu";
import { Scroll } from "@/ui/scroll";
import { EDITOR_PATH, screenForPath } from "@/utils/app-routes";
import { cn } from "@/utils/cn";
import { BulkBar } from "@/views/library/bulk-bar";
import { LibraryBody, type LibraryIndexState } from "@/views/library/library-body";
import { LibraryFooter } from "@/views/library/library-footer";
import { LibraryToolbar } from "@/views/library/library-toolbar";
import { linkToUnison } from "@/views/library/link-to-unison";
import { MostWantedShelf } from "@/views/library/most-wanted-shelf";
import { NewSongPanel } from "@/views/library/new-song-panel";
import { type ProjectCollectionProps, ProjectListColumns } from "@/views/library/project-list";
import { ProjectMenu } from "@/views/library/project-menu";
import { RenameProjectModal } from "@/views/library/rename-project-modal";
import { ResumeCard } from "@/views/library/resume-card";
import { SignedInUnisonUpdates } from "@/views/library/unison-updates";
import { useLibraryActions } from "@/views/library/use-library-actions";
import { useLibrarySelection } from "@/views/library/use-library-selection";
import { useLibraryShortcuts } from "@/views/library/use-library-shortcuts";
import { useLibraryUnison } from "@/views/library/use-library-unison";

interface OpenMenu {
  project: ProjectIndexEntry;
  anchor: MenuAnchor;
}

// -- Constants ----------------------------------------------------------------

const NO_PROJECTS: readonly ProjectIndexEntry[] = [];
const PAGE_LOAD_LOCATION_KEY = "default";
const FIRST_PAINT_MS = 700;
const RISE = "group-data-[first-paint=true]/lib:animate-[library-rise_420ms_var(--ease-emphasized)_both]";

// -- Helpers ------------------------------------------------------------------

function menuKey(menu: OpenMenu): string {
  return menu.anchor.kind === "point"
    ? `${menu.project.id}:${menu.anchor.x}:${menu.anchor.y}`
    : `${menu.project.id}:button`;
}

function focusNextRow(root: HTMLElement | null, visible: readonly ProjectIndexEntry[], removed: Set<string>): boolean {
  const lastRemoved = visible.findLastIndex((project) => removed.has(project.id));
  const next = visible.slice(lastRemoved + 1).find((project) => !removed.has(project.id));
  const target = next && root?.querySelector<HTMLElement>(`[data-project-id="${CSS.escape(next.id)}"] [data-row-open]`);
  target?.focus();
  return Boolean(target);
}

function focusedProjectId(): string | undefined {
  const active = document.activeElement;
  return active instanceof HTMLElement
    ? active.closest<HTMLElement>("[data-project-id]")?.dataset.projectId
    : undefined;
}

function useLibraryProjects() {
  const projects = useAvailableProjects();
  const { fresh, stored } = projects;
  const location = useLocation();
  const [landing, setLanding] = useState(
    () => !onPreview() && location.key === PAGE_LOAD_LOCATION_KEY && screenForPath(location.pathname) === "library",
  );
  useEffect(() => {
    if (landing && fresh) setLanding(false);
  }, [landing, fresh]);
  return { ...projects, redirect: landing && fresh && stored?.length === 0 };
}

const LibraryScreen: React.FC = () => {
  const { entries, local = NO_PROJECTS, open, error, fetchedAt, redirect } = useLibraryProjects();
  const view = useSettingsStore((state) => state.libraryView);
  const setSetting = useSettingsStore((state) => state.set);
  const [chosenSort, setSort] = useState<LibraryOrder>(() => useSettingsStore.getState().librarySort);
  const [chosenFilter, setFilter] = useState<LibraryFilter>("all");
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const shownMenu = useLastPresent(menu);
  const [renaming, setRenaming] = useState<ProjectIndexEntry | null>(null);
  const [firstPaint, setFirstPaint] = useState(true);
  const searchRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const navigate = useNavigate();
  const actions = useLibraryActions(open);

  const live = entries ?? NO_PROJECTS;
  const unison = useLibraryUnison(local, isUnisonSort(chosenSort));
  const showUnison = unison.unison !== null;
  const filter = shownLibraryFilter(chosenFilter, showUnison);
  const sort = shownLibraryOrder(chosenSort, showUnison);
  const { standings } = unison;
  const visible = useMemo(
    () => libraryProjects(live, { filter, query, sort, standings }),
    [live, filter, query, sort, standings],
  );
  const counts = useMemo(() => filterCounts(live), [live]);
  const resume = useMemo(() => resumeProject(live), [live]);
  const storedBytes = useMemo(() => storedAudioBytesTotal(local), [local]);
  const byId = useMemo(() => new Map(local.map((project) => [project.id, project])), [local]);
  const visibleIds = useMemo(() => visible.map((project) => project.id).filter((id) => byId.has(id)), [visible, byId]);
  const byIdRef = useRef(byId);
  const { selectedIds, toggle, selectAll, clear } = useLibrarySelection(visibleIds);
  const selecting = selectedIds.size > 0;
  const selectedProjects = useMemo(
    () => visible.filter((project) => selectedIds.has(project.id)),
    [visible, selectedIds],
  );

  useLayoutEffect(() => {
    byIdRef.current = byId;
  });

  useEffect(() => {
    const timer = setTimeout(() => setFirstPaint(false), FIRST_PAINT_MS);
    return () => clearTimeout(timer);
  }, []);

  const handleOpen = useCallback(
    (id: string) => {
      if (!selecting) actions.open(id);
      else if (byIdRef.current.has(id)) toggle(id, false);
    },
    [selecting, toggle, actions],
  );

  const openMenu = useCallback((id: string, anchor: MenuAnchor) => {
    setMenu((current) => {
      if (anchor.kind === "element" && current?.project.id === id && current.anchor.kind === "element") return null;
      const project = byIdRef.current.get(id);
      return project ? { project, anchor } : null;
    });
  }, []);

  const closeMenu = useCallback(() => setMenu(null), []);

  const deleteProjects = (projects: readonly ProjectIndexEntry[]) => {
    const removed = new Set(projects.map((project) => project.id));
    if (!focusNextRow(mainRef.current, visible, removed)) searchRef.current?.focus();
    actions.remove(projects);
    clear();
  };

  useLibraryShortcuts({
    focusSearch: () => searchRef.current?.focus(),
    newProject: () => {
      createProject();
      navigate(EDITOR_PATH);
    },
    clearSelection: () => {
      if (!selecting || menu || renaming) return false;
      clear();
      return true;
    },
    deleteSelection: () => {
      if (menu || renaming) return false;
      if (selecting) {
        deleteProjects(selectedProjects);
        return true;
      }
      const id = focusedProjectId();
      const project = id ? byId.get(id) : undefined;
      if (!project) return false;
      deleteProjects([project]);
      return true;
    },
  });

  if (redirect) return <Navigate to={EDITOR_PATH} replace />;

  const collection: ProjectCollectionProps = {
    projects: visible,
    now: fetchedAt,
    selectedIds,
    menuProjectId: menu?.project.id ?? null,
    unison: unison.unison,
    onOpen: handleOpen,
    onToggleSelect: toggle,
    onOpenMenu: openMenu,
  };

  const indexState: LibraryIndexState = entries ? "loaded" : error ? "failed" : "loading";

  return (
    <LinkedLyricVideos value={unison.linkedVideos}>
      <div className="flex flex-col flex-1 min-h-0 mb-2 workspace-card">
        <main ref={mainRef} className="flex flex-1 min-h-0 overflow-y-auto overscroll-none">
          <div
            data-first-paint={firstPaint}
            className="group/lib flex flex-col gap-10 flex-1 min-w-0 max-w-[1264px] mx-auto px-16 pt-8 max-[720px]:px-5"
          >
            <div className="grid grid-cols-[minmax(0,1fr)_380px] gap-4 max-[1180px]:grid-cols-[minmax(0,1fr)_320px] max-[880px]:grid-cols-1">
              {resume && <ResumeCard project={resume} now={fetchedAt} onOpen={actions.open} className={RISE} />}
              <NewSongPanel className={cn(RISE, "[animation-delay:60ms]")} />
            </div>
            <SignedInUnisonUpdates
              shown={unison.showNotices}
              items={unison.items}
              projectByLyric={unison.projectByLyric}
              now={fetchedAt}
              onOpenProject={actions.open}
              className={cn(RISE, "[animation-delay:90ms]")}
            />
            {unison.showWantedShelf && <MostWantedShelf className={cn(RISE, "[animation-delay:90ms]")} />}
            <section
              aria-label="All projects"
              className={cn(RISE, "[animation-delay:120ms] flex flex-col flex-1 min-h-90 select-none")}
            >
              <LibraryToolbar
                count={live.length}
                filter={filter}
                counts={counts}
                showUnisonFilter={showUnison}
                onFilterChange={setFilter}
                query={query}
                onQueryChange={setQuery}
                searchRef={searchRef}
                sort={sort}
                onSortChange={setSort}
                view={view}
                onViewChange={(next) => setSetting("libraryView", next)}
                linkableCount={unison.matches.length}
                onLinkAll={() => void linkToUnison(unison.matches)}
              />
              {view === "list" && <ProjectListColumns showUnison={showUnison} />}
              <Scroll className="flex-1 min-h-0 -ml-3 -mr-13">
                <div className="pl-3 pr-13 pb-4">
                  <LibraryBody
                    state={indexState}
                    view={view}
                    collection={collection}
                    query={query}
                    filter={filter}
                    onClearSearch={() => setQuery("")}
                    onShowAll={() => setFilter("all")}
                  />
                </div>
              </Scroll>
            </section>
            <LibraryFooter storedAudioBytes={storedBytes} onManageStorage={actions.manageStorage} />
          </div>
        </main>
        {selecting && (
          <BulkBar
            selectedCount={selectedIds.size}
            visibleCount={visibleIds.length}
            onSelectAll={selectAll}
            onExport={() => actions.exportFiles(selectedProjects.map((project) => project.id))}
            onDelete={() => deleteProjects(selectedProjects)}
            onClear={clear}
          />
        )}
        {shownMenu && (
          <ProjectMenu
            key={menuKey(shownMenu)}
            project={shownMenu.project}
            anchor={menu === shownMenu ? menu.anchor : null}
            onClose={closeMenu}
            onOpen={actions.open}
            onRename={setRenaming}
            onDuplicate={actions.duplicate}
            onExport={(id) => actions.exportFiles([id])}
            onDelete={(project) => deleteProjects([project])}
          />
        )}
        {renaming && (
          <RenameProjectModal
            title={renaming.title}
            onRename={(title) => {
              actions.rename(renaming.id, title);
              setRenaming(null);
            }}
            onClose={() => setRenaming(null)}
          />
        )}
      </div>
    </LinkedLyricVideos>
  );
};

export { LibraryScreen };
