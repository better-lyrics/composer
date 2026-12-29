import type { ProjectIndexEntry } from "@/domain/project/index-entry";

interface AvailableProject extends ProjectIndexEntry {
  mainId?: string;
}

function availableProjects(
  local: ProjectIndexEntry[],
  shared: ProjectIndexEntry[],
  origin: string,
): AvailableProject[] {
  const sources = new Set(local.map((entry) => entry.restoreId ?? entry.id));
  const copies = new Map(local.flatMap((entry) => (entry.copiedFrom ? [[entry.copiedFrom.id, entry] as const] : [])));
  const used = new Set(local.map((entry) => entry.id));
  const projects: AvailableProject[] = [...local];
  for (const entry of shared) {
    if (entry.previewOrigin === origin && entry.previewSourceId && sources.has(entry.previewSourceId)) continue;
    const copy = copies.get(entry.id);
    if (copy && copy.updatedAt === entry.updatedAt && copy.copiedFrom?.mediaRevision === entry.mediaRevision) continue;
    // Imported project ids can collide across sites. Only use a synthetic key in the view.
    let id = `main:${entry.id}`;
    while (used.has(id)) id = `main:${id}`;
    used.add(id);
    projects.push({ ...entry, id, mainId: entry.id, unisonLyricId: undefined });
  }
  return projects;
}

export type { AvailableProject };
export { availableProjects };
