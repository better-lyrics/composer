import { trackWords } from "@braccato/insync/line-track";
import type { SyllableAddress } from "@braccato/insync/selection-model";
import { useProjectStore } from "@/stores/project";
import { MenuItem, MenuLabel, MenuSeparator } from "@/ui/menu";
import { type Cue, setExpression } from "@/views/timeline/expression";
import { useTimelineStore } from "@/views/timeline/timeline-store";

const options: [Cue, string][] = [
  ["intensity", "Swell"],
  ["stretch", "Stretch"],
  ["emphasis", "Accent"],
  ["pitch", "Pitch rise"],
];

function ExpressionMenuItem({ address }: { address: SyllableAddress }) {
  const menu = useTimelineStore((s) => s.contextMenu);
  const line = useProjectStore((s) => s.lines.find((l) => l.id === address.lineId));
  if (!menu || !line || !trackWords(line, address.type)?.some((word) => word.id === address.syllableId)) return null;
  return (
    <MenuItem
      label="Vocal expression"
      trail="›"
      onSelect={() =>
        useTimelineStore.getState().setContextMenu({ ...menu, target: { ...address, kind: "word", expression: true } })
      }
    />
  );
}

function ExpressionMenu({ address }: { address: SyllableAddress }) {
  const apply = (cue: Cue) => useProjectStore.getState().commit(setExpression(address, cue));
  return (
    <>
      <MenuLabel>Vocal expression</MenuLabel>
      {options.map(([cue, label]) => (
        <MenuItem key={cue} label={label} onSelect={() => apply(cue)} />
      ))}
      <MenuSeparator />
      <MenuItem label="Clear expression" onSelect={() => apply("clear")} />
    </>
  );
}

export { ExpressionMenu, ExpressionMenuItem };
