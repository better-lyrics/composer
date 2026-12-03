/**
 * @vitest-environment node
 */

import { wouldDropCrossInstance } from "@braccato/insync/cross-instance";
import type { LyricLine } from "@braccato/insync/line";
import { lineFromFields } from "@braccato/insync/line-from-fields";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { describe, expect, it } from "vitest";

const grouped = (id: string, gid: string, inst: number): LyricLine =>
  lineFromFields(
    {
      id,
      text: "x",
      agentId: "v1",
      groupId: gid,
      instanceIdx: inst,
      templateLineIdx: 0,
    },
    DEFAULT_SPLIT_CHARACTER,
  );
const plain = (id: string): LyricLine => lineFromFields({ id, text: "x", agentId: "v1" }, DEFAULT_SPLIT_CHARACTER);

describe("wouldDropCrossInstance", () => {
  it("refuses move between two instances of the same group", () => {
    expect(wouldDropCrossInstance(grouped("a", "g1", 0), grouped("b", "g1", 1))).toBe(true);
  });

  it("refuses move between two different groups", () => {
    expect(wouldDropCrossInstance(grouped("a", "g1", 0), grouped("b", "g2", 0))).toBe(true);
  });

  it("refuses move from a group to a standalone row", () => {
    expect(wouldDropCrossInstance(grouped("a", "g1", 0), plain("b"))).toBe(true);
  });

  it("refuses move from a standalone row to a group", () => {
    expect(wouldDropCrossInstance(plain("a"), grouped("b", "g1", 0))).toBe(true);
  });

  it("allows move within the same instance", () => {
    expect(wouldDropCrossInstance(grouped("a", "g1", 0), grouped("b", "g1", 0))).toBe(false);
  });

  it("allows move between two standalone rows", () => {
    expect(wouldDropCrossInstance(plain("a"), plain("b"))).toBe(false);
  });

  it("treats a line with groupId but no instanceIdx as different from one with both", () => {
    // Edge case: a line that lost instanceIdx mid-edit shouldn't merge with a properly-grouped one
    const partial: LyricLine = lineFromFields(
      { id: "a", text: "x", agentId: "v1", groupId: "g1" },
      DEFAULT_SPLIT_CHARACTER,
    );
    expect(wouldDropCrossInstance(partial, grouped("b", "g1", 0))).toBe(true);
  });
});
