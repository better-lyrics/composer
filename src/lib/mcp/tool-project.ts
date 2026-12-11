import type { LyricLine } from "@braccato/insync/line";
import { ToolInputError } from "@/domain/mcp/tool-args";
import { openProjectIdSnapshot } from "@/lib/open-project-session";
import { type AudioSource, useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { isTransientLines } from "@/stores/project/transient-lines";
import { useSeparationStore } from "@/stores/separation";

// -- Types --------------------------------------------------------------------

interface OpenSong {
  projectId: string;
  audio: AudioSource;
  vocals: string | undefined;
}

// -- Functions ----------------------------------------------------------------

/**
 * The bridge routes a call to the tab showing its project, but the tab may have
 * switched projects since. Never write to whatever happens to be open.
 */
function requireOpenProject(projectId: string | undefined): string {
  const openId = openProjectIdSnapshot();
  if (!openId) throw new ToolInputError("No project is open in this Composer tab.");
  if (projectId && projectId !== openId) {
    throw new ToolInputError(`Project ${projectId} is no longer open in this tab. Call list_projects again.`);
  }
  return openId;
}

/** The open project and the audio it plays, captured before a long wait (a decode, a detection). */
function openSong(projectId: string): OpenSong {
  return { projectId, audio: useAudioStore.getState().source, vocals: useSeparationStore.getState().stemUrls.vocals };
}

/** After a long wait: refuses a reply built from one song's audio and another's lyrics, or from replaced audio. */
function requireSameSong(song: OpenSong): void {
  const now = openSong(song.projectId);
  if (openProjectIdSnapshot() === song.projectId && now.audio === song.audio && now.vocals === song.vocals) return;
  throw new ToolInputError(
    "The project or its audio changed in Composer while this ran. Call list_projects, then try again.",
  );
}

function requireEditableLines(): LyricLine[] {
  const { lines } = useProjectStore.getState();
  if (isTransientLines(lines)) {
    throw new ToolInputError("The user is in the middle of an edit in Composer. Try again in a moment.");
  }
  return lines;
}

function linesById(lines: LyricLine[], ids: readonly string[]): Map<string, LyricLine> {
  const byId = new Map(lines.map((line) => [line.id, line]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    throw new ToolInputError(`Unknown lineId: ${missing.join(", ")}. Read the ids from get_lines.`);
  }
  return byId;
}

// -- Exports ------------------------------------------------------------------

export { linesById, openSong, requireEditableLines, requireOpenProject, requireSameSong };
