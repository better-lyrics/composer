import { pasteLyrics } from "@braccato/insync/commands/edit-text";
import { lineFromFields } from "@braccato/insync/line-from-fields";
import { mainTrack } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { beforeEach, describe, expect, it } from "vitest";
import { setSinger } from "@/lib/mcp/singer-tool";
import { adoptOpenProjectId } from "@/lib/open-project-session";
import { INITIAL_STATE, useProjectStore } from "@/stores/project";

describe("set_singer", () => {
  beforeEach(() => {
    useProjectStore.setState(INITIAL_STATE);
    useProjectStore.getState().clearHistory();
    const store = useProjectStore.getState();
    store.commit(
      pasteLyrics(store.lines, [
        lineFromFields({ id: "a", text: "call and response", agentId: "v1" }, DEFAULT_SPLIT_CHARACTER),
      ]),
    );
    adoptOpenProjectId("p1");
  });

  it("regression: one undo takes back both a new singer and the lines given to it", () => {
    const agentsBefore = useProjectStore.getState().agents;

    setSinger({ lineIds: ["a"], newSinger: { name: "Guest" } });
    useProjectStore.getState().undo();

    expect(useProjectStore.getState().agents).toEqual(agentsBefore);
    expect(mainTrack(useProjectStore.getState().lines[0]).agentId).toBe("v1");
  });
});
