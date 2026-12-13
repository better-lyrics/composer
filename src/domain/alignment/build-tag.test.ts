import { describe, expect, it } from "vitest";
import { readBuildTag, withBuildTag } from "@/domain/alignment/build-tag";

// -- Fixtures -----------------------------------------------------------------

const TTML =
  '<tt xmlns="http://www.w3.org/ns/ttml" xmlns:composer="https://composer.betterlyrics.org/ttml" composer:timing="Word"><body><div>' +
  '<p begin="0:01.000" end="0:02.000"><span begin="0:01.000" end="0:01.500">Lanterns </span><span begin="0:01.500" end="0:02.000">drift</span></p>' +
  "</div></body></tt>";

const TAG = { untouched: 22, played: 18, fixed: 12, handSynced: 6, handEdited: false };

function tagValue(ttml: string): string {
  return ttml.match(/composer:build="([0-9a-z]{8})"/)?.[1] ?? "";
}

// -- Tests --------------------------------------------------------------------

describe("build tag", () => {
  it("round-trips the counts and flag through the root element", () => {
    const tagged = withBuildTag(TTML, TAG);
    expect(tagged).toMatch(/^<tt [^>]* composer:build="[0-9a-z]{8}">/);
    expect(readBuildTag(tagged)).toEqual(TAG);
  });

  it("never touches lyric text that looks like the attribute", () => {
    const lyric = TTML.replace(">drift<", '> composer:build="abcdefgh"<');
    const tagged = withBuildTag(lyric, TAG);
    expect(tagged).toContain('> composer:build="abcdefgh"<');
    expect(readBuildTag(tagged)).toEqual(TAG);
  });

  it("never leaves the root with an undeclared prefix or a second build attribute", () => {
    const undeclared = TTML.replace(' xmlns:composer="https://composer.betterlyrics.org/ttml"', "");
    expect(withBuildTag(undeclared, TAG)).toBe(undeclared);
    const stale = TTML.replace("<tt ", '<tt composer:build="old" ');
    expect(withBuildTag(stale, TAG).match(/composer:build=/g)).toHaveLength(1);
  });

  it("names the aligner and each line's state only when auto-aligned lines are exported, and keeps the counts readable", () => {
    const details = { aligners: ["3.6.2 model-a sha256:ab12", 'model "b"'], lineStates: "f" };
    const stale = TTML.replace("<tt ", '<tt composer:aligner="old" composer:aligned="hh" ');
    const tagged = withBuildTag(stale, TAG, details);
    expect(tagged).toContain(
      ' composer:aligner="3.6.2 model-a sha256:ab12; model &quot;b&quot;" composer:aligned="f">',
    );
    expect(tagged.match(/composer:aligne[rd]=/g)).toHaveLength(2);
    expect(readBuildTag(tagged)).toEqual(TAG);
    expect(withBuildTag(stale, { ...TAG, untouched: 0, fixed: 0 }, details)).not.toContain("composer:aligne");
    expect(withBuildTag(TTML, TAG, { ...details, lineStates: "fh" })).not.toContain("composer:aligned");
  });

  it("names the agents that timed lines, replacing an older list, even when no auto-aligned line is exported", () => {
    const details = { aligners: [], lineStates: "hh", agents: ["gpt-6.3-astra via Codex"] };
    const stale = TTML.replace("<tt ", '<tt composer:agents="old" ');
    const tagged = withBuildTag(stale, { ...TAG, untouched: 0, fixed: 0 }, details);

    expect(tagged.match(/composer:agents="[^"]*"/g)).toEqual(['composer:agents="gpt-6.3-astra via Codex"']);
    expect(withBuildTag(stale, TAG, { ...details, agents: [] })).not.toContain("composer:agents");
  });

  it("reads a changed character or a tag moved to another song as nothing", () => {
    const value = tagValue(withBuildTag(TTML, TAG));
    const flipped = value.slice(0, 7) + (value[7] === "a" ? "b" : "a");
    expect(readBuildTag(withBuildTag(TTML, TAG).replace(value, flipped))).toBeNull();

    const otherSong = TTML.replace("</div>", '<p begin="0:03.000" end="0:04.000">Home</p></div>');
    const moved = withBuildTag(otherSong, TAG).replace(tagValue(withBuildTag(otherSong, TAG)), value);
    expect(readBuildTag(moved)).toBeNull();
  });
});
