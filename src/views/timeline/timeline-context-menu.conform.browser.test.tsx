import { lineText } from "@braccato/insync/line-text";
import { mainTrack, timedSyllables } from "@braccato/insync/line-track";
import { beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { useProjectStore } from "@/stores/project";
import { useSettingsStore } from "@/stores/settings";
import { createGroup, createLine, createWord } from "@/test/factories";
import { render } from "@/test/render";
import { storedWordAddress } from "@/test/word-address";
import { ConfirmModalHost } from "@/ui/confirm-modal";
import { getSplitCharacter } from "@/utils/split-character";
import { TimelineContextMenu } from "@/views/timeline/timeline-context-menu";
import { useTimelineStore } from "@/views/timeline/timeline-store";

// -- Fixtures -----------------------------------------------------------------

const DARK = "We were dancing in the dark";
const MORNING = "Till the morning came";

function seedProject() {
  useProjectStore.setState({
    groups: [createGroup({ id: "g1", label: "Chorus" })],
    lines: [
      createLine({
        id: "c1",
        text: DARK,
        words: [createWord({ text: DARK, begin: 0, end: 2 })],
        groupId: "g1",
        instanceIdx: 0,
        templateLineIdx: 0,
      }),
      createLine({
        id: "c2",
        text: MORNING,
        words: [createWord({ text: MORNING, begin: 2.5, end: 4 })],
        groupId: "g1",
        instanceIdx: 0,
        templateLineIdx: 1,
      }),
      createLine({
        id: "l3",
        text: "we were dancin in the dark",
        words: [createWord({ text: "we were dancin in the dark", begin: 20, end: 22 })],
      }),
      createLine({
        id: "l4",
        text: "till mornin came",
        words: [createWord({ text: "till mornin came", begin: 22.4, end: 24 })],
      }),
    ],
  });
}

function seedSecondGroup() {
  useProjectStore.setState({
    groups: [createGroup({ id: "g1", label: "Chorus" }), createGroup({ id: "g2", label: "Bridge" })],
    lines: [
      ...useProjectStore.getState().lines,
      createLine({
        id: "b1",
        text: "Hold on",
        words: [createWord({ text: "Hold on", begin: 40, end: 41 })],
        groupId: "g2",
        instanceIdx: 0,
        templateLineIdx: 0,
      }),
      createLine({
        id: "b2",
        text: "Just a while",
        words: [createWord({ text: "Just a while", begin: 41, end: 42 })],
        groupId: "g2",
        instanceIdx: 0,
        templateLineIdx: 1,
      }),
    ],
  });
}

function openGutterMenu(lineIds: string[]) {
  useTimelineStore.setState({
    contextMenu: { x: 100, y: 100, target: { kind: "gutter", lineId: lineIds[0], lineIndex: 2 } },
    selectedWords: lineIds.map((lineId) => storedWordAddress(lineId, 0, "word")),
  });
}

function renderMenu() {
  return render(
    <>
      <TimelineContextMenu />
      <ConfirmModalHost />
    </>,
  );
}

// -- Tests --------------------------------------------------------------------

describe("TimelineContextMenu conform to group", () => {
  beforeEach(() => {
    seedProject();
  });

  it("offers the group when the selection length matches its template", async () => {
    openGutterMenu(["l3", "l4"]);
    const screen = await renderMenu();

    await expect.element(screen.getByRole("menuitem", { name: 'Conform to "Chorus"' })).toBeInTheDocument();
  });

  it("hides the action when the selection length differs from the template", async () => {
    openGutterMenu(["l3"]);
    const screen = await renderMenu();

    await expect.element(screen.getByRole("menuitem", { name: "Add line above" })).toBeInTheDocument();
    await expect.element(screen.getByRole("menuitem", { name: /Conform/ })).not.toBeInTheDocument();
  });

  it("hides the action when a selected line already belongs to a group", async () => {
    useTimelineStore.setState({
      contextMenu: { x: 100, y: 100, target: { kind: "gutter", lineId: "c2", lineIndex: 1 } },
      selectedWords: [storedWordAddress("c2", 0, "word"), storedWordAddress("l3", 0, "word")],
    });
    const screen = await renderMenu();

    await expect.element(screen.getByRole("menuitem", { name: "Add line above" })).toBeInTheDocument();
    await expect.element(screen.getByRole("menuitem", { name: /Conform/ })).not.toBeInTheDocument();
  });

  it("lists every matching group when more than one qualifies", async () => {
    seedSecondGroup();
    openGutterMenu(["l3", "l4"]);
    const screen = await renderMenu();

    await expect.element(screen.getByRole("menuitem", { name: "Chorus", exact: true })).toBeInTheDocument();
    await expect.element(screen.getByRole("menuitem", { name: "Bridge", exact: true })).toBeInTheDocument();
  });

  it("conforms to the group picked from the list, not the first one", async () => {
    seedSecondGroup();
    openGutterMenu(["l3", "l4"]);
    const screen = await renderMenu();

    await screen.getByRole("menuitem", { name: "Bridge", exact: true }).click();
    await screen.getByRole("button", { name: "Conform", exact: true }).click();

    await expect.poll(() => useProjectStore.getState().lines[2].groupId).toBe("g2");
    const [, , third, fourth] = useProjectStore.getState().lines;
    expect(lineText(third, getSplitCharacter())).toBe("Hold on");
    expect(timedSyllables(mainTrack(third))[0].begin).toBe(20);
    expect(lineText(fourth, getSplitCharacter())).toBe("Just a while");
    expect(fourth.instanceIdx).toBe(1);
  });

  it("conforms the selection into a new instance once confirmed", async () => {
    openGutterMenu(["l3", "l4"]);
    const screen = await renderMenu();

    await screen.getByRole("menuitem", { name: 'Conform to "Chorus"' }).click();
    await screen.getByRole("button", { name: "Conform", exact: true }).click();

    await expect.poll(() => useProjectStore.getState().lines[2].groupId).toBe("g1");
    const [, , third, fourth] = useProjectStore.getState().lines;
    expect(third.instanceIdx).toBe(1);
    expect(third.templateLineIdx).toBe(0);
    expect(lineText(third, getSplitCharacter())).toBe(DARK);
    expect(timedSyllables(mainTrack(third))[0].begin).toBe(20);
    expect(fourth.instanceIdx).toBe(1);
    expect(fourth.templateLineIdx).toBe(1);
    expect(lineText(fourth, getSplitCharacter())).toBe(MORNING);
    expect(timedSyllables(mainTrack(fourth))[0].begin).toBe(22.5);
  });

  it("restores the original lines on undo", async () => {
    openGutterMenu(["l3", "l4"]);
    const screen = await renderMenu();

    await screen.getByRole("menuitem", { name: 'Conform to "Chorus"' }).click();
    await screen.getByRole("button", { name: "Conform", exact: true }).click();
    await expect.poll(() => useProjectStore.getState().lines[2].groupId).toBe("g1");

    useProjectStore.getState().undo();

    const [, , third, fourth] = useProjectStore.getState().lines;
    expect(third.groupId).toBeUndefined();
    expect(lineText(third, getSplitCharacter())).toBe("we were dancin in the dark");
    expect(timedSyllables(mainTrack(third))[0].begin).toBe(20);
    expect(lineText(fourth, getSplitCharacter())).toBe("till mornin came");
  });

  it("skips the confirmation when the setting is off", async () => {
    useSettingsStore.setState({ confirmConformToGroup: false });
    openGutterMenu(["l3", "l4"]);
    const screen = await renderMenu();

    await screen.getByRole("menuitem", { name: 'Conform to "Chorus"' }).click();

    await expect.poll(() => useProjectStore.getState().lines[2].groupId).toBe("g1");
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("changes nothing when the confirmation is cancelled", async () => {
    openGutterMenu(["l3", "l4"]);
    const before = useProjectStore.getState().lines;
    const screen = await renderMenu();

    await screen.getByRole("menuitem", { name: 'Conform to "Chorus"' }).click();
    await screen.getByRole("button", { name: "Cancel" }).click();

    await expect.poll(() => document.querySelector("dialog")).toBeNull();
    expect(useProjectStore.getState().lines).toBe(before);
  });

  it("dismisses the menu on Escape without conforming", async () => {
    openGutterMenu(["l3", "l4"]);
    const before = useProjectStore.getState().lines;
    const screen = await renderMenu();
    await expect.poll(() => screen.getByRole("menu").element().contains(document.activeElement)).toBe(true);

    await userEvent.keyboard("{Escape}");

    await expect.poll(() => useTimelineStore.getState().contextMenu).toBeNull();
    expect(useProjectStore.getState().lines).toBe(before);
  });
});

describe("TimelineContextMenu conform to a group that shares timing", () => {
  beforeEach(() => {
    seedProject();
    const [c1, c2, l3, l4] = useProjectStore.getState().lines;
    useProjectStore.setState({
      groups: [createGroup({ id: "g1", label: "Chorus", sharesTiming: true, ownTimingInstances: [0, 1] })],
      lines: [
        c1,
        c2,
        l3,
        l4,
        createLine({
          id: "s1",
          text: DARK,
          words: [createWord({ text: DARK, begin: 40, end: 42 })],
          groupId: "g1",
          instanceIdx: 2,
          templateLineIdx: 0,
        }),
        createLine({
          id: "s2",
          text: MORNING,
          words: [createWord({ text: MORNING, begin: 43, end: 45 })],
          groupId: "g1",
          instanceIdx: 2,
          templateLineIdx: 1,
        }),
      ],
    });
    useProjectStore.getState().clearHistory();
  });

  async function conformToChorus() {
    openGutterMenu(["l3", "l4"]);
    const screen = await renderMenu();
    await screen.getByRole("menuitem", { name: 'Conform to "Chorus"' }).click();
    await screen.getByRole("button", { name: "Conform", exact: true }).click();
    await expect.poll(() => useProjectStore.getState().lines[2].groupId).toBe("g1");
  }

  it("copies the timing of a shared instance, not an own-timing one", async () => {
    await conformToChorus();

    expect(timedSyllables(mainTrack(useProjectStore.getState().lines[3]))[0].begin).toBe(23);
  });

  describe("regressions", () => {
    it("regression: the new instance does not inherit a removed instance's own timing", async () => {
      await conformToChorus();

      expect(useProjectStore.getState().lines[2].instanceIdx).toBe(1);
      expect(useProjectStore.getState().groups[0].ownTimingInstances).toEqual([0]);
    });

    it("regression: undo restores the lines and the group in one step", async () => {
      await conformToChorus();

      useProjectStore.getState().undo();

      expect(useProjectStore.getState().lines[2].groupId).toBeUndefined();
      expect(useProjectStore.getState().groups[0].ownTimingInstances).toEqual([0, 1]);
    });
  });
});
