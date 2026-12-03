import { lineFromFields } from "@braccato/insync/line-from-fields";
import { describe, expect, it } from "vitest";
import { useProjectStore } from "@/stores/project";
import { installUtilitiesUsedIn } from "@/test/browser-css";
import { render } from "@/test/render";
import { getSplitCharacter } from "@/utils/split-character";
import { EditPanel } from "@/views/edit";
import { findRepeatingStandaloneSections } from "@/views/grouping/repeating-sections";

// -- Fixtures -----------------------------------------------------------------

const line = (id: string, text: string) => lineFromFields({ id, text, agentId: "v1" }, getSplitCharacter());

function songWithTwoChoruses() {
  return [
    line("v1", "Walking down the empty street"),
    line("c1a", "Hold me close tonight"),
    line("c1b", "Never let me go"),
    line("c1c", "Stay until the dawn"),
    line("v2", "Morning comes and I am gone"),
    line("c2a", "Hold me close tonight"),
    line("c2b", "Never let me go"),
    line("c2c", "Stay until the dawn"),
  ];
}

const store = () => useProjectStore.getState();

// -- Tests --------------------------------------------------------------------

describe("EditPanel · grouping suggestions", () => {
  it("offers to group repeated sections and groups them in one click", async () => {
    useProjectStore.setState({ activeTab: "edit", lines: songWithTwoChoruses(), groups: [] });
    const screen = await render(<EditPanel />);

    await screen.getByRole("button", { name: "Group them" }).click();

    await expect.poll(() => store().groups).toHaveLength(1);
    const grouped = store().lines.filter((candidate) => candidate.groupId !== undefined);
    expect(grouped.map((candidate) => candidate.id)).toEqual(["c1a", "c1b", "c1c", "c2a", "c2b", "c2c"]);
    await expect.element(screen.getByRole("button", { name: "Group them" })).not.toBeInTheDocument();
  });

  it("groups with shared timing when new groups share it", async () => {
    useProjectStore.setState({ activeTab: "edit", lines: songWithTwoChoruses(), groups: [] });
    const screen = await render(<EditPanel />);

    await screen.getByRole("button", { name: "Group them" }).click();

    await expect.poll(() => store().groups[0]?.sharesTiming).toBe(true);
  });

  it("groups in one undo step", async () => {
    useProjectStore.setState({ activeTab: "edit", lines: songWithTwoChoruses(), groups: [] });
    store().clearHistory();
    const screen = await render(<EditPanel />);
    await screen.getByRole("button", { name: "Group them" }).click();
    await expect.poll(() => store().groups).toHaveLength(1);

    store().undo();

    expect(store().groups).toEqual([]);
    expect(store().lines.every((candidate) => candidate.groupId === undefined)).toBe(true);
  });

  describe("regressions", () => {
    it("regression: hides the suggestion while the lyrics are being typed", async () => {
      useProjectStore.setState({ activeTab: "edit", lines: songWithTwoChoruses(), groups: [] });
      const screen = await render(<EditPanel />);
      await expect.element(screen.getByRole("button", { name: "Group them" })).toBeVisible();

      screen.container.querySelector("textarea")?.focus();

      await expect.element(screen.getByRole("button", { name: "Group them" })).not.toBeInTheDocument();
      screen.container.querySelector("textarea")?.blur();
      await expect.element(screen.getByRole("button", { name: "Group them" })).toBeVisible();
    });

    it("regression: never pushes the text down", async () => {
      useProjectStore.setState({ activeTab: "edit", lines: songWithTwoChoruses(), groups: [] });
      const screen = await render(<EditPanel />);
      await expect.element(screen.getByRole("button", { name: "Group them" })).toBeVisible();
      const utilities = await installUtilitiesUsedIn(screen.container);
      const textarea = screen.container.querySelector("textarea");
      if (!textarea) throw new Error("textarea not rendered");
      const topWithSuggestion = textarea.getBoundingClientRect().top;

      store().dismissSuggestion(findRepeatingStandaloneSections(store().lines, getSplitCharacter())[0].fingerprint);

      await expect.element(screen.getByRole("button", { name: "Group them" })).not.toBeInTheDocument();
      expect(textarea.getBoundingClientRect().top).toBe(topWithSuggestion);
      utilities.remove();
    });
  });

  describe("edge cases", () => {
    it("offers nothing when no section repeats", async () => {
      useProjectStore.setState({ activeTab: "edit", lines: songWithTwoChoruses().slice(0, 5), groups: [] });
      const screen = await render(<EditPanel />);

      await expect.element(screen.getByText("Lyrics Editor")).toBeVisible();
      expect(screen.container.textContent).not.toContain("Group them");
    });

    it("keeps a dismissed suggestion hidden", async () => {
      useProjectStore.setState({ activeTab: "edit", lines: songWithTwoChoruses(), groups: [] });
      const screen = await render(<EditPanel />);

      await screen.getByRole("button", { name: "Dismiss suggestion" }).click();

      await expect.element(screen.getByRole("button", { name: "Group them" })).not.toBeInTheDocument();
      expect(store().groups).toEqual([]);
    });
  });
});
