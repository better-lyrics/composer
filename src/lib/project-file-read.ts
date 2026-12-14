import { DEFAULT_SYLLABLE_SPLIT_DEFAULTS } from "@/domain/project/syllable-split-defaults";
import { PROJECT_BUNDLE_FORMAT } from "@/lib/project-bundle";
import type { ProjectFile, StoredProjectFile } from "@/lib/project-file";
import { SAVED_PROJECT_VERSION, type SavedProject, type StoredProject, upgradeSavedProject } from "@/lib/saved-project";

// -- Types --------------------------------------------------------------------

type ProjectFileContents =
  | { kind: "project"; project: ProjectFile }
  | { kind: "bundle"; projects: ProjectFile[]; unreadable: number; previousVersions: StoredProjectFile[] };

// -- Constants ----------------------------------------------------------------

const LOG_PREFIX = "[ProjectFileRead]";
const PROJECT_FILE_EXTENSIONS: readonly string[] = [".composer", ".json", ".ttml-project.json"];
const PROJECT_FILE_ACCEPT = PROJECT_FILE_EXTENSIONS.join(",");
const PROJECT_FILE_EXTENSIONS_LABEL = PROJECT_FILE_EXTENSIONS.filter(
  (extension) => !PROJECT_FILE_EXTENSIONS.some((other) => other !== extension && extension.endsWith(other)),
).join(" ");
const SUPPORTED_VERSIONS: readonly number[] = Array.from({ length: SAVED_PROJECT_VERSION }, (_, index) => index + 1);

// -- Parsing ------------------------------------------------------------------

function isProjectFileName(name: string): boolean {
  const lowered = name.toLowerCase();
  return PROJECT_FILE_EXTENSIONS.some((extension) => lowered.endsWith(extension));
}

function isProjectFilePayload(value: unknown): value is StoredProject & { projectId?: unknown } {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value) && "lines" in value && "metadata" in value
  );
}

function isProjectBundlePayload(value: unknown): value is { projects: unknown[]; previousVersions?: unknown } {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { format?: unknown; projects?: unknown };
  return candidate.format === PROJECT_BUNDLE_FORMAT && Array.isArray(candidate.projects);
}

function readStoredProjectFile(parsed: unknown): StoredProjectFile {
  if (!isProjectFilePayload(parsed)) throw new Error("Not a Composer project file");
  const { projectId, ...project } = parsed;
  if (!SUPPORTED_VERSIONS.includes(project.version)) {
    throw new Error(`Unsupported project version: ${project.version}`);
  }
  return typeof projectId === "string" && projectId !== "" ? { ...project, projectId } : project;
}

function parseProjectFile(parsed: unknown): ProjectFile {
  const { projectId, ...stored } = readStoredProjectFile(parsed);
  if (!stored.syllableSplitDefaults) stored.syllableSplitDefaults = DEFAULT_SYLLABLE_SPLIT_DEFAULTS;
  const project = upgradeSavedProject(stored);
  return projectId === undefined ? project : { ...project, projectId };
}

function hasProjectContent(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const { metadata, lines } = value as { metadata?: unknown; lines?: unknown };
  return typeof metadata === "object" && metadata !== null && Array.isArray(lines);
}

function readPreviousVersion(item: unknown): StoredProjectFile {
  if (!hasProjectContent(item)) throw new Error("Not a Composer project file");
  return readStoredProjectFile(item);
}

function parsePreviousVersions(previousVersions: unknown): StoredProjectFile[] {
  if (!Array.isArray(previousVersions)) return [];
  return previousVersions.flatMap((item: unknown) => {
    try {
      return [readPreviousVersion(item)];
    } catch (error) {
      console.warn(LOG_PREFIX, "skipped an earlier version the backup could not read", error);
      return [];
    }
  });
}

function parseBundle(projects: readonly unknown[], previousVersions: unknown): ProjectFileContents {
  const readable: ProjectFile[] = [];
  let unreadable = 0;
  for (const item of projects) {
    try {
      readable.push(parseProjectFile(item));
    } catch (error) {
      unreadable += 1;
      console.warn(LOG_PREFIX, "skipped a project the backup could not read", error);
    }
  }
  return { kind: "bundle", projects: readable, unreadable, previousVersions: parsePreviousVersions(previousVersions) };
}

// -- Reading ------------------------------------------------------------------

function parseProjectFileContents(text: string): ProjectFileContents {
  const parsed: unknown = JSON.parse(text);
  if (isProjectBundlePayload(parsed)) return parseBundle(parsed.projects, parsed.previousVersions);
  return { kind: "project", project: parseProjectFile(parsed) };
}

async function readProjectFile(file: File): Promise<ProjectFile> {
  return parseProjectFile(JSON.parse(await file.text()));
}

function savedProjectFromFile(file: ProjectFile, savedAt: number): SavedProject {
  const { projectId: _projectId, lastOpenedOrigin: _origin, ...project } = file;
  return { ...project, version: SAVED_PROJECT_VERSION, savedAt, hasUnexportedImport: true };
}

// -- Exports ------------------------------------------------------------------

export type { ProjectFileContents };
export {
  isProjectFileName,
  PROJECT_FILE_ACCEPT,
  PROJECT_FILE_EXTENSIONS,
  PROJECT_FILE_EXTENSIONS_LABEL,
  parseProjectFileContents,
  readProjectFile,
  savedProjectFromFile,
};
