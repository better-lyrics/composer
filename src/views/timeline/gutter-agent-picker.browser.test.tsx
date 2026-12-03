import { DEFAULT_AGENTS } from "@braccato/insync/agent-colors";
import { describe, expect, it } from "vitest";
import { useProjectStore } from "@/stores/project";
import { render } from "@/test/render";
import { GutterAgentPicker } from "@/views/timeline/gutter-agent-picker";

describe("GutterAgentPicker", () => {
  it("renders a swatch button with the agent color", async () => {
    useProjectStore.setState({ agents: [...DEFAULT_AGENTS] });
    const screen = await render(<GutterAgentPicker lineId="line-1" lineIndex={0} agentId="v1" numberHeight={44} />);
    expect(screen.container.querySelector("button")).not.toBeNull();
  });

  it("opens a popover listing all available agents when clicked", async () => {
    useProjectStore.setState({ agents: [...DEFAULT_AGENTS] });
    const screen = await render(<GutterAgentPicker lineId="line-1" lineIndex={0} agentId="v1" numberHeight={44} />);
    const trigger = screen.container.querySelector("button") as HTMLButtonElement;
    await trigger.click();
    await expect.poll(() => document.querySelectorAll("button").length).toBeGreaterThan(1);
  });

  it("labels the new agent name input in the popover", async () => {
    useProjectStore.setState({ agents: [...DEFAULT_AGENTS] });
    const screen = await render(<GutterAgentPicker lineId="line-1" lineIndex={0} agentId="v1" numberHeight={44} />);
    const trigger = screen.container.querySelector("button") as HTMLButtonElement;
    await trigger.click();
    await expect.element(screen.getByRole("textbox", { name: "New agent name" })).toBeInTheDocument();
  });
});
