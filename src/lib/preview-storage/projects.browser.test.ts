import { expect, it } from "vitest";
import { markSnapshotBackedUp, readSnapshot, savePreviewCopy, storeSelectedCopy } from "@/lib/preview-storage/projects";
import { loadProjectAudio, saveProjectAudio } from "@/lib/project-audio";
import { restoreProjectBundle } from "@/lib/project-import";
import {
  listProjectIndex,
  loadProjectIndexEntry,
  markProjectOpened,
  removeProjectData,
  saveProjectRecord,
} from "@/lib/project-repository";
import { loadProjectRecord } from "@/lib/project-storage";
import { createAudioFile } from "@/test/audio-fixtures";
import { songTitled, storedProject } from "@/test/projects";

it("keeps preview autosaves together until the main site takes over the copy", async () => {
  const origin = "https://pr-18.dev.composer.betterlyrics.org";
  const save = (title: string) =>
    savePreviewCopy(origin, "a", {
      project: storedProject(songTitled(title)),
      audio: createAudioFile("local.wav"),
    });
  await saveProjectRecord("a", storedProject(songTitled("Original")));
  const first = await save("First");
  if (!first) throw new Error("Missing copy");
  expect(await save("Second")).toBe(first);
  expect((await loadProjectIndexEntry(first))?.previewSourceId).toBe("a");
  expect((await loadProjectRecord(first))?.metadata.title).toBe("Second");
  expect((await loadProjectAudio(first))?.name).toBe("local.wav");
  await markProjectOpened(first, Date.now());
  expect((await loadProjectIndexEntry(first))?.previewSourceId).toBeUndefined();
  expect(await save("Third")).not.toBe(first);
  expect((await loadProjectRecord(first))?.metadata.title).toBe("Second");
  expect((await loadProjectRecord("a"))?.metadata.title).toBe("Original");
  expect(await listProjectIndex()).toHaveLength(3);
});

it("does not back up a freshly opened main project again on reload, but backs up its first edit", async () => {
  const id = await storeSelectedCopy({ project: storedProject() }, "main-id");
  await markProjectOpened(id, Date.now());
  expect((await loadProjectIndexEntry(id))?.previewBackedUp).toBe(true);
  await saveProjectRecord(id, storedProject(songTitled("Edited")));
  expect((await loadProjectIndexEntry(id))?.previewBackedUp).toBeFalsy();
});

it("regression: a late backup cannot mark another tab’s replacement audio as saved", async () => {
  await saveProjectRecord("a", storedProject());
  await saveProjectAudio("a", createAudioFile("first.wav"));
  const snapshot = await readSnapshot("a");
  if (!snapshot) throw new Error("Missing snapshot");
  await saveProjectAudio("a", createAudioFile("second.wav"));
  await markSnapshotBackedUp("a", snapshot);
  expect((await loadProjectIndexEntry("a"))?.previewBackedUp).toBeFalsy();
});

it("regression: restoring a deleted project starts a separate backup that keeps receiving edits", async () => {
  const origin = "https://pr-18.dev.composer.betterlyrics.org";
  const backup = async (recordOnly = false) => {
    const snapshot = await readSnapshot("a", recordOnly);
    if (!snapshot) throw new Error("Missing snapshot");
    return savePreviewCopy(origin, "a", snapshot);
  };
  await saveProjectRecord("a", storedProject());
  await saveProjectAudio("a", createAudioFile("original.wav"));
  const original = await backup();
  if (!original) throw new Error("Missing backup");
  await removeProjectData("a");
  await restoreProjectBundle([{ ...storedProject(), projectId: "a" }], 0, []);
  const restored = await backup();
  if (!restored) throw new Error("Missing restored backup");
  expect(restored).not.toBe(original);
  await saveProjectRecord("a", storedProject(songTitled("Edited after restore")));
  expect(await backup(true)).toBe(restored);
  expect((await loadProjectRecord(restored))?.metadata.title).toBe("Edited after restore");
  expect((await loadProjectAudio(original))?.name).toBe("original.wav");
});

it("keeps a shared project linked until the local copy’s media changes", async () => {
  const id = await storeSelectedCopy({ project: storedProject(), mediaRevision: 7 }, "main-id");
  await markProjectOpened(id, Date.now());
  expect((await loadProjectIndexEntry(id))?.copiedFrom).toEqual({ id: "main-id", mediaRevision: 7 });
  await saveProjectAudio(id, createAudioFile("replacement.wav"));
  expect((await loadProjectIndexEntry(id))?.copiedFrom).toBeUndefined();
});
