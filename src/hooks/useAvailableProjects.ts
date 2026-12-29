import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { type AvailableProject, availableProjects } from "@/domain/project/available-projects";
import { useProjectIndex } from "@/hooks/useProjectIndex";
import { openProject, openSharedProject } from "@/lib/open-project";
import { storageConnection, storageRequest, subscribeStorageFrame } from "@/lib/preview-storage/client";
import { MAIN_ORIGIN } from "@/lib/preview-storage/origins";
import { warnPreviewCopy } from "@/lib/preview-storage/warning";

const MAIN_PROJECTS_KEY = ["preview-storage", "projects"] as const;

function useMainProjects(enabled = true) {
  const connection = useSyncExternalStore(subscribeStorageFrame, storageConnection, storageConnection);
  const connected = connection === "connected";
  const query = useQuery({
    queryKey: MAIN_PROJECTS_KEY,
    queryFn: ({ signal }) => storageRequest({ kind: "list" }, signal),
    enabled: enabled && connected,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: true,
  });
  return {
    shared: connected ? query.data : undefined,
    loading: connection === "connecting" || (connected && query.isPending),
    isError: connected && query.isError,
  };
}

function useAvailableProjects() {
  const index = useProjectIndex();
  const local = index.entries;
  const { shared, loading } = useMainProjects();
  const entries = useMemo((): AvailableProject[] | undefined => {
    if (!local || !shared?.length) return local;
    return availableProjects(local, shared, location.origin);
  }, [local, shared]);
  const open = useCallback(
    async (id: string) => {
      const project = entries?.find((entry) => entry.id === id);
      if (!project?.mainId) {
        await openProject(id);
        return true;
      }
      if (!(await openSharedProject(project.mainId))) return false;
      warnPreviewCopy(project.previewOrigin ?? MAIN_ORIGIN);
      return true;
    },
    [entries],
  );

  return { ...index, local, entries: loading && !entries?.length ? undefined : entries, open };
}

export { MAIN_PROJECTS_KEY, useAvailableProjects, useMainProjects };
