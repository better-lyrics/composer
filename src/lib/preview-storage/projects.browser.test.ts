import { expect, it } from "vitest";
import { markSnapshotBackedUp, readSnapshot, savePreviewCopy, storeSelectedCopy } from "@/lib/preview-storage/projects";
import { loadProjectAudio, saveProjectAudio } from "@/lib/project-audio";
import {
  listProjectIndex,
  loadProjectIndexEntry,
  markProjectOpened,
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
  expect((await loadProjectRecord(first))?.metadata.title).toBe("Second");
  expect((await loadProjectAudio(first))?.name).toBe("local.wav");
  await markProjectOpened(first, Date.now());
  expect(await save("Third")).not.toBe(first);
  expect((await loadProjectRecord(first))?.metadata.title).toBe("Second");
  expect((await loadProjectRecord("a"))?.metadata.title).toBe("Original");
  expect(await listProjectIndex()).toHaveLength(3);
});

it("does not back up a freshly opened main project again on reload, but backs up its first edit", async () => {
  const id = await storeSelectedCopy({ project: storedProject() });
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
