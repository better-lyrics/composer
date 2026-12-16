import type { LyricCommand } from "@braccato/insync/commands/command";
import { refused, withLines } from "@braccato/insync/commands/outcome";
import { trackField, trackWords } from "@braccato/insync/line-track";
import { withFieldWords } from "@braccato/insync/line-word-track-edits";
import { isEmptyPassthrough } from "@braccato/insync/passthrough";
import type { SyllableAddress } from "@braccato/insync/selection-model";
import type { WordTiming } from "@braccato/insync/word-timing";
import type { XmlAttr } from "@braccato/insync/xml-node";

const NS = "https://betterlyrics.org/ttml/expression/v1";
const curves = {
  intensity: "0:0 0.3:1 0.7:0.8 1:0",
  stretch: "0:0 0.45:1 1:0",
  emphasis: "0:0 0.2:1 1:0",
  pitch: "0:0 0.7:5 1:0",
};
type Cue = keyof typeof curves | "clear";

// A local namespace declaration travels with the span through paste and export.
// Resolve inherited prefixes without changing foreign attributes or ruby markup.
function withExpression(word: WordTiming, cue: Cue, inherited: XmlAttr[]): WordTiming {
  const { passthrough, ...rest } = word;
  const { attrs = [], ...kept } = passthrough ?? {};
  const prefixes = new Map([...inherited, ...attrs].filter(([name]) => name.startsWith("xmlns:")));
  const isCue = (name: string) => {
    const [prefix, channel] = name.split(":");
    return (
      prefixes.get(`xmlns:${prefix}`) === NS && Object.hasOwn(curves, channel) && (cue === "clear" || channel === cue)
    );
  };
  const next = attrs.filter(([name]) => !isCue(name));
  if (cue !== "clear") {
    let prefix = "bl";
    while (prefixes.has(`xmlns:${prefix}`) && prefixes.get(`xmlns:${prefix}`) !== NS) prefix += "x";
    if (!attrs.some(([key]) => key === `xmlns:${prefix}`)) next.push([`xmlns:${prefix}`, NS]);
    next.push([`${prefix}:${cue}`, curves[cue]]);
  }
  const updated = { ...kept, ...(next.length && { attrs: next }) };
  return isEmptyPassthrough(updated) ? rest : { ...rest, passthrough: updated };
}

function setExpression(address: SyllableAddress, cue: Cue): LyricCommand {
  return {
    note: { command: "set vocal expression", args: [address.lineId, address.syllableId, cue] },
    copiesSharedTiming: false,
    run(root, ctx) {
      const line = root.lines.find((l) => l.id === address.lineId);
      if (!line) return refused({ reason: "line-gone", lineId: address.lineId });
      const words = trackWords(line, address.type);
      if (!words?.some((word) => word.id === address.syllableId)) return refused({ reason: "word-gone", address });
      const inherited = [
        ...(root.passthrough.tt?.attrs ?? []),
        ...(root.passthrough.body?.attrs ?? []),
        ...(line.passthrough?.attrs ?? []),
      ];
      const edited = words.map((word) =>
        word.id === address.syllableId ? withExpression(word, cue, inherited) : word,
      );
      return withLines(
        root,
        root.lines.map((l) => (l === line ? withFieldWords(line, trackField(address.type), edited, ctx.splitChar) : l)),
      );
    },
  };
}

export type { Cue };
export { setExpression };
