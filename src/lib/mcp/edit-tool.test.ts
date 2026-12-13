import type { LinkGroup } from "@braccato/insync/group";
import { lineFromFields } from "@braccato/insync/line-from-fields";
import { backgroundText, lineText } from "@braccato/insync/line-text";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { beforeEach, describe, expect, it } from "vitest";
import { ToolInputError } from "@/domain/mcp/tool-args";
import { editLyricLines } from "@/lib/mcp/edit-tool";
import { adoptOpenProjectId } from "@/lib/open-project-session";
import { INITIAL_STATE, useProjectStore } from "@/stores/project";

const chorus: LinkGroup = { id: "g1", label: "Chorus", color: "#f472b6", templateVersion: 1 };

function chorusLine(id: string, instanceIdx: number, templateLineIdx: number, text: string) {
  return lineFromFields(
    { id, text, agentId: "v1", groupId: "g1", instanceIdx, templateLineIdx },
    DEFAULT_SPLIT_CHARACTER,
  );
}

function textOf(id: string): string | undefined {
  const line = useProjectStore.getState().lines.find((candidate) => candidate.id === id);
  return line && lineText(line, DEFAULT_SPLIT_CHARACTER);
}

describe("edit_lines", () => {
  beforeEach(() => {
    useProjectStore.setState(INITIAL_STATE);
    useProjectStore.getState().restoreLyrics({
      lines: [
        chorusLine("c1a", 0, 0, "paper boats at dawn"),
        chorusLine("c1b", 0, 1, "drifting past the pier"),
        lineFromFields({ id: "v1", text: "the harbour lights go out", agentId: "v1" }, DEFAULT_SPLIT_CHARACTER),
        chorusLine("c2a", 1, 0, "paper boats at dawn"),
        chorusLine("c2b", 1, 1, "drifting past the pier"),
      ],
      groups: [chorus],
    });
    adoptOpenProjectId("p1");
  });

  it("regression: two copies of a chorus line typed differently keep both texts, and the reply names the line that left its link", () => {
    const result = editLyricLines({
      lines: [
        { lineId: "c1a", text: "paper boats at dusk" },
        { lineId: "c2a", text: "paper boats at noon" },
      ],
    });

    expect(textOf("c1a")).toBe("paper boats at dusk");
    expect(textOf("c2a")).toBe("paper boats at noon");
    expect(result).toMatchObject({ saved: 2, detachedLineIds: ["c2a"] });
  });

  it("refuses a change that takes lines out of their link, naming the group", () => {
    expect(() =>
      editLyricLines({
        lines: [
          { lineId: "v1", text: "a quiet street below" },
          { lineId: "c2b", text: "the harbour lights go out" },
        ],
      }),
    ).toThrow(
      new ToolInputError(
        "This edit would detach Chorus from their link. Ask the user to make it in Composer's Edit tab.",
      ),
    );
  });

  it("regression: refuses different background vocals for copies of one linked line instead of keeping only the last", () => {
    const edit = () =>
      editLyricLines({
        lines: [
          { lineId: "c1a", backgroundText: "(stay)" },
          { lineId: "c2a", backgroundText: "(go)" },
        ],
      });

    expect(edit).toThrow(ToolInputError);
    expect(useProjectStore.getState().canUndo()).toBe(false);
  });

  it("lets a copy that has left its link take background vocals of its own", () => {
    const detached = editLyricLines({
      lines: [
        { lineId: "c1a", text: "paper boats at dusk" },
        { lineId: "c2a", text: "paper boats at noon" },
      ],
    });
    expect(detached).toMatchObject({ detachedLineIds: ["c2a"] });

    expect(() =>
      editLyricLines({
        lines: [
          { lineId: "c1a", backgroundText: "(stay)" },
          { lineId: "c2a", backgroundText: "(go)" },
        ],
      }),
    ).not.toThrow();
    const background = (id: string) => {
      const line = useProjectStore.getState().lines.find((candidate) => candidate.id === id);
      return line && backgroundText(line, DEFAULT_SPLIT_CHARACTER);
    };
    expect([background("c1a"), background("c2a")]).toEqual(["(stay)", "(go)"]);
  });

  it("regression: an edit keeps the background vocals of every row, including one with brackets in its main text", () => {
    const bracketed = lineFromFields(
      { id: "b1", text: "hold (on) to me", backgroundText: "(stay)", agentId: "v1" },
      DEFAULT_SPLIT_CHARACTER,
    );
    const backed = lineFromFields(
      { id: "b2", text: "lanterns drift", backgroundText: "(away)", agentId: "v1" },
      DEFAULT_SPLIT_CHARACTER,
    );
    useProjectStore.getState().restoreLyrics({ lines: [bracketed, backed], groups: [] });

    editLyricLines({ lines: [{ lineId: "b2", text: "lanterns drifting" }] });

    const background = (id: string) => {
      const line = useProjectStore.getState().lines.find((candidate) => candidate.id === id);
      return line && backgroundText(line, DEFAULT_SPLIT_CHARACTER);
    };
    expect(textOf("b1")).toBe("hold (on) to me");
    expect(background("b1")).toBe("(stay)");
    expect(textOf("b2")).toBe("lanterns drifting");
    expect(background("b2")).toBe("(away)");
  });
});
