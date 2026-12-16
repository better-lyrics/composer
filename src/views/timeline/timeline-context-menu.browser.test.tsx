import { backgroundText } from "@braccato/insync/line-text";
import { backgroundTrack, mainTrack, roleWords, timedSyllables } from "@braccato/insync/line-track";
import { describe, expect, it } from "vitest";
import { useAudioStore } from "@/stores/audio";
import { useProjectStore } from "@/stores/project";
import { createLine, createWord, createWords } from "@/test/factories";
import { render } from "@/test/render";
import { storedWordAddress } from "@/test/word-address";
import { getSplitCharacter } from "@/utils/split-character";
import { TimelineContextMenu } from "@/views/timeline/timeline-context-menu";
import { useTimelineStore } from "@/views/timeline/timeline-store";

function findButton(pattern: RegExp): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll("button")).find((b) => pattern.test(b.textContent ?? ""));
}

function openWordContextMenu(lineId: string) {
  useTimelineStore.setState({
    contextMenu: {
      x: 100,
      y: 100,
      target: { kind: "word", ...storedWordAddress(lineId, 0, "word") },
    },
    selectedWords: [storedWordAddress(lineId, 0, "word")],
  });
}

describe("TimelineContextMenu", () => {
  it("renders nothing when no context menu is set", async () => {
    useTimelineStore.setState({ contextMenu: null });
    await render(<TimelineContextMenu />);
    const explicitButton = Array.from(document.querySelectorAll("button")).find((b) =>
      /explicit/i.test(b.textContent ?? ""),
    );
    expect(explicitButton).toBeUndefined();
  });

  it("opens the menu when contextMenu state is set", async () => {
    const line = createLine({ words: [createWord({ text: "hi", begin: 0, end: 1 })] });
    useProjectStore.setState({ lines: [line] });
    openWordContextMenu(line.id);
    await render(<TimelineContextMenu />);
    expect(document.querySelectorAll("button").length).toBeGreaterThan(0);
  });

  it("dismisses the menu when an outside click occurs", async () => {
    const line = createLine({ words: [createWord({ text: "hi", begin: 0, end: 1 })] });
    useProjectStore.setState({ lines: [line] });
    openWordContextMenu(line.id);
    await render(<TimelineContextMenu />);
    expect(useTimelineStore.getState().contextMenu).not.toBeNull();
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(useTimelineStore.getState().contextMenu).toBeNull();
  });

  it("adds a vocal cue to one timed syllable", async () => {
    const line = createLine({ words: [createWord({ text: "Stay", begin: 0, end: 1 })] });
    useProjectStore.setState({ lines: [line] });
    openWordContextMenu(line.id);
    await render(<TimelineContextMenu />);
    findButton(/Vocal expression/)?.click();
    await expect.poll(() => findButton(/Stretch/) !== undefined).toBe(true);
    findButton(/Stretch/)?.click();
    const word = roleWords(useProjectStore.getState().lines[0], "main")?.[0];
    expect(word?.passthrough?.attrs).toContainEqual(["bl:stretch", "0:0 0.45:1 1:0"]);
  });

  it("toggles word explicit flag when the 'Mark explicit' action is invoked", async () => {
    const line = createLine({
      words: [createWord({ text: "darn", begin: 0, end: 1 })],
    });
    useProjectStore.setState({ lines: [line] });
    openWordContextMenu(line.id);
    await render(<TimelineContextMenu />);
    const explicitButton = Array.from(document.querySelectorAll("button")).find((b) =>
      /explicit/i.test(b.textContent ?? ""),
    );
    expect(explicitButton).toBeDefined();
    explicitButton?.click();
    const updated = roleWords(useProjectStore.getState().lines[0], "main")?.[0];
    expect(updated?.explicit).toBe(true);
  });

  it("shows 'Merge syllables' on a syllable-group word and collapses the group to one word when clicked", async () => {
    const line = createLine({
      words: createWords([
        { text: "ev", begin: 0, end: 0.3, syllableGroupId: "g_every" },
        { text: "er", begin: 0.3, end: 0.6, syllableGroupId: "g_every" },
        { text: "y", begin: 0.6, end: 1, syllableGroupId: "g_every" },
      ]),
    });
    useProjectStore.setState({ lines: [line] });
    useTimelineStore.setState({
      contextMenu: {
        x: 100,
        y: 100,
        target: { kind: "word", ...storedWordAddress(line.id, 1, "word") },
      },
      selectedWords: [storedWordAddress(line.id, 1, "word")],
    });
    await render(<TimelineContextMenu />);

    const mergeBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      /Merge syllables/i.test(b.textContent ?? ""),
    );
    expect(mergeBtn).toBeDefined();
    mergeBtn?.click();

    const words = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(words).toHaveLength(1);
    expect(words[0].text).toBe("every");
    expect(words[0].begin).toBe(0);
    expect(words[0].end).toBe(1);
    expect(words[0].joinsNext).toBe(false);
  });

  it("hides 'Merge syllables' on a standalone word", async () => {
    const line = createLine({ words: [createWord({ text: "hello", begin: 0, end: 1 })] });
    useProjectStore.setState({ lines: [line] });
    useTimelineStore.setState({
      contextMenu: {
        x: 100,
        y: 100,
        target: { kind: "word", ...storedWordAddress(line.id, 0, "word") },
      },
      selectedWords: [storedWordAddress(line.id, 0, "word")],
    });
    await render(<TimelineContextMenu />);

    const mergeBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      /Merge syllables/i.test(b.textContent ?? ""),
    );
    expect(mergeBtn).toBeUndefined();
  });

  it("shows 'Split word' on a word target and dispatches timeline:split-word when clicked", async () => {
    const line = createLine({ words: [createWord({ text: "hello", begin: 0, end: 1 })] });
    useProjectStore.setState({ lines: [line] });
    openWordContextMenu(line.id);
    await render(<TimelineContextMenu />);

    const splitWordBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      b.textContent?.trim().startsWith("Split word"),
    );
    expect(splitWordBtn).toBeDefined();

    let dispatched = false;
    const onSplitWord = () => {
      dispatched = true;
    };
    window.addEventListener("timeline:split-word", onSplitWord);
    splitWordBtn?.click();
    window.removeEventListener("timeline:split-word", onSplitWord);

    expect(dispatched).toBe(true);
  });

  it("snaps a gapped syllable group flush when 'Snap syllables flush' is clicked", async () => {
    const line = createLine({
      words: createWords([
        { text: "beau", begin: 0, end: 0.3, syllableGroupId: "g_beau" },
        { text: "ti", begin: 0.5, end: 0.8, syllableGroupId: "g_beau" },
        { text: "ful", begin: 1.0, end: 1.3, syllableGroupId: "g_beau" },
      ]),
    });
    useProjectStore.setState({ lines: [line] });
    useTimelineStore.setState({
      contextMenu: {
        x: 100,
        y: 100,
        target: { kind: "word", ...storedWordAddress(line.id, 1, "word") },
      },
      selectedWords: [storedWordAddress(line.id, 1, "word")],
    });
    await render(<TimelineContextMenu />);

    const snapBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      /Snap syllables flush/i.test(b.textContent ?? ""),
    );
    expect(snapBtn).toBeDefined();
    snapBtn?.click();

    const words = timedSyllables(mainTrack(useProjectStore.getState().lines[0]));
    expect(words[0].end).toBe(words[1].begin);
    expect(words[1].end).toBe(words[2].begin);
    expect(words[0].begin).toBe(0);
    expect(words[2].end).toBe(1.3);
  });
});

describe("TimelineContextMenu background provenance", () => {
  function bgLine() {
    return createLine({
      id: "l1",
      text: "main",
      words: [createWord({ text: "main", begin: 0, end: 1 })],
      backgroundText: "ooh aah",
      backgroundWords: createWords([
        { text: "ooh", sep: " ", begin: 1, end: 1.5 },
        { text: "aah", begin: 1.5, end: 2 },
      ]),
      backgroundTextSource: "extraction",
    });
  }

  it("stamps backgroundTextSource manual when a bg word is deleted but others remain", async () => {
    useProjectStore.setState({ lines: [bgLine()] });
    useTimelineStore.setState({
      contextMenu: {
        x: 100,
        y: 100,
        target: { kind: "word", ...storedWordAddress("l1", 0, "bg") },
      },
      selectedWords: [storedWordAddress("l1", 0, "bg")],
    });
    await render(<TimelineContextMenu />);

    findButton(/Delete word/i)?.click();

    const updated = useProjectStore.getState().lines[0];
    expect(timedSyllables(backgroundTrack(updated)).map((w) => w.text + w.sep)).toEqual(["aah"]);
    expect(backgroundTrack(updated)?.source).toBe("manual");
  });

  it("clears all three background fields when the last bg word is deleted", async () => {
    const single = createLine({
      id: "l1",
      text: "main",
      words: [createWord({ text: "main", begin: 0, end: 1 })],
      backgroundText: "ooh",
      backgroundWords: [createWord({ text: "ooh", begin: 1, end: 2 })],
      backgroundTextSource: "extraction",
    });
    useProjectStore.setState({ lines: [single] });
    useTimelineStore.setState({
      contextMenu: {
        x: 100,
        y: 100,
        target: { kind: "word", ...storedWordAddress("l1", 0, "bg") },
      },
      selectedWords: [storedWordAddress("l1", 0, "bg")],
    });
    await render(<TimelineContextMenu />);

    findButton(/Delete word/i)?.click();

    const updated = useProjectStore.getState().lines[0];
    expect(roleWords(updated, "bg")).toBeUndefined();
    expect(backgroundText(updated, getSplitCharacter())).toBeUndefined();
    expect(backgroundTrack(updated)?.source).toBeUndefined();
  });

  it("stamps backgroundTextSource manual when a bg word is added via 'Add word here'", async () => {
    useAudioStore.setState({ duration: 10 });
    useProjectStore.setState({ lines: [bgLine()] });
    useTimelineStore.setState({
      contextMenu: {
        x: 100,
        y: 100,
        target: { kind: "track", lineId: "l1", lineIndex: 0, time: 5, type: "bg" },
      },
    });
    await render(<TimelineContextMenu />);

    findButton(/Add word here/i)?.click();

    const updated = useProjectStore.getState().lines[0];
    expect(roleWords(updated, "bg")?.length).toBe(3);
    expect(backgroundTrack(updated)?.source).toBe("manual");
  });

  it("stamps backgroundTextSource manual when bg words are merged", async () => {
    useProjectStore.setState({ lines: [bgLine()] });
    useTimelineStore.setState({
      contextMenu: {
        x: 100,
        y: 100,
        target: { kind: "word", ...storedWordAddress("l1", 0, "bg") },
      },
      selectedWords: [storedWordAddress("l1", 0, "bg"), storedWordAddress("l1", 1, "bg")],
    });
    await render(<TimelineContextMenu />);

    findButton(/Merge words/i)?.click();

    const updated = useProjectStore.getState().lines[0];
    expect(timedSyllables(backgroundTrack(updated))).toHaveLength(1);
    expect(backgroundTrack(updated)?.source).toBe("manual");
  });

  it("leaves background provenance untouched when a main word is deleted", async () => {
    const line = createLine({
      id: "l1",
      text: "I love",
      words: createWords([
        { text: "I", sep: " ", begin: 0, end: 0.5 },
        { text: "love", begin: 0.5, end: 1 },
      ]),
      backgroundText: "ooh",
      backgroundWords: [createWord({ text: "ooh", begin: 1, end: 2 })],
      backgroundTextSource: "extraction",
    });
    useProjectStore.setState({ lines: [line] });
    useTimelineStore.setState({
      contextMenu: {
        x: 100,
        y: 100,
        target: { kind: "word", ...storedWordAddress("l1", 0, "word") },
      },
      selectedWords: [storedWordAddress("l1", 0, "word")],
    });
    await render(<TimelineContextMenu />);

    findButton(/Delete word/i)?.click();

    expect(backgroundTrack(useProjectStore.getState().lines[0])?.source).toBe("extraction");
  });
});

describe("TimelineContextMenu · split into words on the bg track", () => {
  function openBgWordContextMenu(lineId: string) {
    useTimelineStore.setState({
      contextMenu: {
        x: 100,
        y: 100,
        target: { kind: "word", ...storedWordAddress(lineId, 0, "bg") },
      },
      selectedWords: [storedWordAddress(lineId, 0, "bg")],
    });
  }

  it("regression: offers 'Split into words' on a sentence-long bg word and splits it", async () => {
    const line = createLine({
      text: "main line",
      words: createWords([
        { text: "main", sep: " ", begin: 0, end: 2 },
        { text: "line", begin: 2, end: 4 },
      ]),
      backgroundText: "ooh yeah baby",
      backgroundWords: [createWord({ text: "ooh yeah baby", begin: 1, end: 4 })],
    });
    useProjectStore.setState({ lines: [line] });
    openBgWordContextMenu(line.id);
    await render(<TimelineContextMenu />);

    const splitButton = findButton(/^Split into words/);
    expect(splitButton).toBeDefined();
    splitButton?.click();

    await expect
      .poll(() => roleWords(useProjectStore.getState().lines[0], "bg")?.map((w) => w.text + w.sep))
      .toEqual(["ooh ", "yeah ", "baby"]);
    expect(timedSyllables(mainTrack(useProjectStore.getState().lines[0]))).toEqual(timedSyllables(mainTrack(line)));
  });

  it("hides 'Split into words' on a bg track that is already one word per word", async () => {
    const line = createLine({
      text: "main line",
      words: createWords([
        { text: "main", sep: " ", begin: 0, end: 2 },
        { text: "line", begin: 2, end: 4 },
      ]),
      backgroundText: "ooh yeah",
      backgroundWords: createWords([
        { text: "ooh", sep: " ", begin: 1, end: 2 },
        { text: "yeah", begin: 2, end: 3 },
      ]),
    });
    useProjectStore.setState({ lines: [line] });
    openBgWordContextMenu(line.id);
    await render(<TimelineContextMenu />);

    expect(findButton(/^Split into words/)).toBeUndefined();
  });
});

describe("TimelineContextMenu · add word on a bg track with untimed text", () => {
  it("regression: 'Add word here' times the existing untimed bg text instead of replacing it", async () => {
    useAudioStore.setState({ duration: 10 });
    const line = createLine({
      id: "l1",
      text: "main",
      words: [createWord({ text: "main", begin: 0, end: 1 })],
      backgroundText: "ooh yeah",
    });
    useProjectStore.setState({ lines: [line] });
    useTimelineStore.setState({
      contextMenu: { x: 100, y: 100, target: { kind: "track", lineId: "l1", lineIndex: 0, time: 5, type: "bg" } },
    });
    await render(<TimelineContextMenu />);

    findButton(/Add word here/i)?.click();

    await expect
      .poll(() => roleWords(useProjectStore.getState().lines[0], "bg")?.map((w) => w.text + w.sep))
      .toEqual(["ooh ", "yeah"]);
    expect(backgroundText(useProjectStore.getState().lines[0], getSplitCharacter())).toBe("ooh yeah");
    const firstBegin = roleWords(useProjectStore.getState().lines[0], "bg")?.[0].begin ?? -1;
    expect(firstBegin).toBeGreaterThan(4.5);
    expect(firstBegin).toBeLessThanOrEqual(5);
  });

  describe("group label", () => {
    function openGroupMenuOver(lineCount: number) {
      const lines = Array.from({ length: lineCount }, (_, i) =>
        createLine({ words: [createWord({ text: `w${i}`, begin: i, end: i + 0.5 })] }),
      );
      useProjectStore.setState({ lines, groups: [] });
      const last = lines.length - 1;
      useTimelineStore.setState({
        contextMenu: {
          x: 100,
          y: 100,
          target: { kind: "word", ...storedWordAddress(lines[last].id, 0, "word") },
        },
        selectedWords: [storedWordAddress(lines[0].id, 0, "word"), storedWordAddress(lines[last].id, 0, "word")],
      });
    }

    it("counts a single filled gap in the singular", async () => {
      openGroupMenuOver(3);
      await render(<TimelineContextMenu />);
      expect(findButton(/^Group/)?.textContent).toContain("Group 3 lines (incl. 1 gap)");
    });

    it("counts several filled gaps in the plural", async () => {
      openGroupMenuOver(4);
      await render(<TimelineContextMenu />);
      expect(findButton(/^Group/)?.textContent).toContain("Group 4 lines (incl. 2 gaps)");
    });
  });

  it("copies a word from its menu and pastes it where the empty track was right-clicked", async () => {
    const source = createLine({ words: [createWord({ text: "hi", begin: 0, end: 1 })] });
    const target = createLine({ text: "" });
    useAudioStore.setState({ duration: 30 });
    useProjectStore.setState({ lines: [source, target] });
    useTimelineStore.setState({ clipboard: null, pasteMode: { status: "idle" } });
    openWordContextMenu(source.id);
    await render(<TimelineContextMenu />);

    await expect.poll(() => findButton(/^Copy word/)).toBeDefined();
    findButton(/^Copy word/)?.click();
    await expect.poll(() => useTimelineStore.getState().clipboard?.entries.length).toBe(1);

    useTimelineStore.setState({
      contextMenu: {
        x: 100,
        y: 100,
        target: { kind: "track", lineId: target.id, lineIndex: 1, time: 5, type: "word" },
      },
    });
    await expect.poll(() => findButton(/^Paste here/)).toBeDefined();
    findButton(/^Paste here/)?.click();

    await expect
      .poll(() => roleWords(useProjectStore.getState().lines[1], "main")?.[0])
      .toMatchObject({ text: "hi", sep: "", begin: 5, end: 6, joinsNext: false });
  });
});
