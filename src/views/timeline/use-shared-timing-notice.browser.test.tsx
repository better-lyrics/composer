import type { LinkGroup } from "@braccato/insync/group";
import type { LyricLine } from "@braccato/insync/line";
import { fieldsOfLine } from "@braccato/insync/line-from-fields";
import { Toaster } from "sonner";
import { describe, expect, it } from "vitest";
import { useProjectStore } from "@/stores/project";
import { createGroup, createLine, createWord, createWords } from "@/test/factories";
import { render } from "@/test/render";
import { HeaderNotices } from "@/ui/notices/header-notices";
import { getSplitCharacter } from "@/utils/split-character";
import { useSharedTimingNotice } from "@/views/timeline/use-shared-timing-notice";

// -- Fixtures -----------------------------------------------------------------

const member = (instanceIdx: number, begin?: number, groupId = "g1"): LyricLine =>
  createLine({
    id: `${groupId}-c${instanceIdx}`,
    text: "go now",
    groupId,
    instanceIdx,
    templateLineIdx: 0,
    ...(begin === undefined
      ? {}
      : {
          words: createWords([
            { text: "go", sep: " ", begin, end: begin + 1 },
            { text: "now", begin: begin + 1, end: begin + 2 },
          ]),
        }),
  });

const OLD_CHORUS = createGroup({ id: "g1", label: "Chorus" });

function seed(groups: LinkGroup[], lines: LyricLine[]) {
  useProjectStore.setState({ groups, lines, dismissedSuggestions: [] });
  useProjectStore.getState().clearHistory();
}

const store = () => useProjectStore.getState();
const INLINE_TEXT = "Chorus 1 is synced. Share its timing with 2 instances?";

const SharedTimingNotices: React.FC = () => <HeaderNotices kinds={[useSharedTimingNotice()]} />;

async function renderBanner() {
  return render(
    <>
      <Toaster />
      <SharedTimingNotices />
    </>,
  );
}

// -- Tests --------------------------------------------------------------------

describe("Shared timing notice", () => {
  it("suggests sharing timing for an old group with a synced instance", async () => {
    seed([OLD_CHORUS], [member(0, 10), member(1), member(2)]);
    const screen = await renderBanner();
    await screen.getByRole("button", { name: "Chorus 1 can share its timing" }).click();

    await expect.element(screen.getByText(INLINE_TEXT)).toBeVisible();
  });

  it("shares the group's timing on accept", async () => {
    seed([OLD_CHORUS], [member(0, 10), member(1), member(2)]);
    const screen = await renderBanner();
    await screen.getByRole("button", { name: "Share timing" }).click();

    await expect.poll(() => store().groups[0].sharesTiming).toBe(true);
    await expect.element(screen.getByText("Chorus shares timing in 3 instances")).toBeVisible();
    expect(screen.container.textContent).not.toContain(INLINE_TEXT);
  });

  it("hides on dismiss and stays hidden", async () => {
    seed([OLD_CHORUS], [member(0, 10), member(1), member(2)]);
    const screen = await renderBanner();
    await screen.getByRole("button", { name: "Dismiss suggestion" }).click();

    await expect.poll(() => store().dismissedSuggestions).toEqual(["shared-timing:g1"]);
    store().restoreLyrics({ lines: [member(0, 10), member(1), member(2), member(3)] });
    await expect.poll(() => store().lines.length).toBe(4);
    expect(screen.container.textContent).not.toContain("is synced");
  });

  it("offers a review for several groups", async () => {
    const verse = createGroup({ id: "g2", label: "Verse" });
    seed([OLD_CHORUS, verse], [member(0, 10), member(1), member(0, 30, "g2"), member(1, undefined, "g2")]);
    const screen = await renderBanner();

    await expect.element(screen.getByRole("button", { name: "Review" })).toBeVisible();
  });

  describe("edge cases", () => {
    it("does not show for a group that already shares timing", async () => {
      seed([createGroup({ id: "g1", label: "Chorus", sharesTiming: true })], [member(0, 10), member(1)]);
      const screen = await renderBanner();

      expect(screen.container.textContent).toBe("");
    });

    it("does not show when no instance is synced", async () => {
      seed([OLD_CHORUS], [member(0), member(1)]);
      const screen = await renderBanner();

      expect(screen.container.textContent).toBe("");
    });

    it("does not show when every instance has timing", async () => {
      seed([OLD_CHORUS], [member(0, 10), member(1, 30)]);
      const screen = await renderBanner();

      expect(screen.container.textContent).toBe("");
    });

    it("asks for a review when sharing replaces the own timing of a timed instance", async () => {
      seed(
        [OLD_CHORUS],
        [
          member(0, 10),
          createLine({
            ...fieldsOfLine(member(1, 30), getSplitCharacter()),
            words: [createWord({ text: "go", sep: " ", begin: 30, end: 31.5 })],
          }),
          member(2),
        ],
      );
      const screen = await renderBanner();
      expect(screen.container.textContent).not.toContain("Share timing");
      await screen.getByRole("button", { name: "Review" }).click();

      await expect
        .element(
          screen.getByText("Chorus 1 is synced. Share its timing with 2 instances? 1 of them loses its own timing."),
        )
        .toBeVisible();
      await screen.getByRole("button", { name: "Share", exact: true }).click();

      await expect
        .element(screen.getByText("Chorus shares timing in 3 instances. The own timing of 1 instance was replaced."))
        .toBeVisible();
      await expect.element(screen.getByRole("button", { name: "Undo" })).toBeVisible();
    });

    it("uses the singular for one instance with no timing", async () => {
      seed([OLD_CHORUS], [member(0, 10), member(1)]);
      const screen = await renderBanner();
      await screen.getByRole("button", { name: "Chorus 1 can share its timing" }).click();

      await expect.element(screen.getByText("Chorus 1 is synced. Share its timing with 1 instance?")).toBeVisible();
    });
  });

  describe("invariants", () => {
    it("shares in one undo step and leaves the lines unchanged", async () => {
      seed([OLD_CHORUS], [member(0, 10), member(1), member(2)]);
      const before = store().lines;
      const screen = await renderBanner();
      await screen.getByRole("button", { name: "Share timing" }).click();
      await expect.poll(() => store().groups[0].sharesTiming).toBe(true);

      expect(store().lines).toEqual(before);
      store().undo();
      expect(store().groups[0].sharesTiming).toBeUndefined();
      expect(store().canUndo()).toBe(false);
    });
  });
});
