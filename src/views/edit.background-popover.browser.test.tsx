import { pasteLyrics } from "@braccato/insync/commands/edit-text";
import { pasteLines } from "@braccato/insync/commands/instance-rows";
import { backgroundText } from "@braccato/insync/line-text";
import { backgroundTrack } from "@braccato/insync/line-track";
import { beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { useProjectStore } from "@/stores/project";
import { createLine } from "@/test/factories";
import { fieldUpdates } from "@/test/field-updates";
import { render } from "@/test/render";
import { getSplitCharacter } from "@/utils/split-character";
import { EditPanel } from "@/views/edit";

// -- Helpers ------------------------------------------------------------------

async function openBackgroundPopover() {
  const screen = await render(<EditPanel />);
  await screen.getByRole("button", { name: "BG", exact: true }).click();
  const input = screen.getByRole("textbox", { name: "Background vocals text" });
  await expect.element(input).toBeInTheDocument();
  return input;
}

function extractedLine() {
  return createLine({ id: "l1", text: "Hello world", backgroundText: "ooh", backgroundTextSource: "extraction" });
}

// -- Tests --------------------------------------------------------------------

beforeEach(() => {
  useProjectStore.setState({ activeTab: "edit" });
});

describe("background vocals popover", () => {
  it("writes edited text on Enter as one undo step", async () => {
    useProjectStore
      .getState()
      .commit(
        pasteLyrics(useProjectStore.getState().lines, [
          createLine({ id: "l1", text: "Hello world", backgroundText: "yea" }),
        ]),
      );
    const input = await openBackgroundPopover();

    await input.fill("yeah");
    await userEvent.keyboard("{Enter}");
    await expect.element(input).not.toBeInTheDocument();
    await expect.poll(() => backgroundText(useProjectStore.getState().lines[0], getSplitCharacter())).toBe("yeah");

    useProjectStore.getState().undo();
    expect(backgroundText(useProjectStore.getState().lines[0], getSplitCharacter())).toBe("yea");
  });

  it("opens from the keyboard and returns focus to its trigger on close", async () => {
    useProjectStore.setState({ lines: [createLine({ id: "l1", text: "Hello world" })] });
    const screen = await render(<EditPanel />);
    const trigger = screen.getByRole("button", { name: "BG", exact: true });
    await expect.element(trigger).toBeVisible();

    (trigger.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("textbox", { name: "Background vocals text" })).toHaveFocus();
    await expect.element(trigger).toHaveAttribute("aria-expanded", "true");

    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("textbox", { name: "Background vocals text" })).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
    await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
  });
});

describe("regressions", () => {
  it("regression #277: shows background text changed outside Edit when the popover opens", async () => {
    useProjectStore.setState({ lines: [createLine({ id: "l1", text: "Hello world", backgroundText: "yea" })] });
    const screen = await render(<EditPanel />);

    useProjectStore.getState().commit(pasteLines(fieldUpdates([{ id: "l1", updates: { backgroundText: "yeah" } }])));
    await screen.getByRole("button", { name: "BG", exact: true }).click();

    await expect.element(screen.getByRole("textbox", { name: "Background vocals text" })).toHaveValue("yeah");
  });

  it("regression #277: closing the popover keeps background text changed outside Edit", async () => {
    useProjectStore.setState({ lines: [createLine({ id: "l1", text: "Hello world", backgroundText: "yea" })] });
    const screen = await render(<EditPanel />);

    useProjectStore.getState().commit(pasteLines(fieldUpdates([{ id: "l1", updates: { backgroundText: "yeah" } }])));
    await screen.getByRole("button", { name: "BG", exact: true }).click();
    await screen.getByRole("textbox", { name: "Background vocals text" }).click();
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => backgroundText(useProjectStore.getState().lines[0], getSplitCharacter())).toBe("yeah");
  });

  it("regression: blurring without an edit leaves the line and history untouched", async () => {
    useProjectStore.getState().commit(pasteLyrics(useProjectStore.getState().lines, [extractedLine()]));
    const linesBefore = useProjectStore.getState().lines;
    const input = await openBackgroundPopover();

    (input.element() as HTMLInputElement).blur();

    expect(useProjectStore.getState().lines).toBe(linesBefore);
    useProjectStore.getState().undo();
    expect(useProjectStore.getState().lines).not.toBe(linesBefore);
  });

  it("regression: pressing Enter without an edit keeps an extracted background", async () => {
    useProjectStore.getState().commit(pasteLyrics(useProjectStore.getState().lines, [extractedLine()]));
    const linesBefore = useProjectStore.getState().lines;
    const input = await openBackgroundPopover();

    await input.click();
    await userEvent.keyboard("{Enter}");
    await expect.element(input).not.toBeInTheDocument();

    expect(useProjectStore.getState().lines).toBe(linesBefore);
    expect(backgroundTrack(useProjectStore.getState().lines[0])?.source).toBe("extraction");
  });
});
