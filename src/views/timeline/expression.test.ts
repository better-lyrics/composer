import { roleWords } from "@braccato/insync/line-track";
import { expect, it } from "vitest";
import { useProjectStore } from "@/stores/project";
import { exportedTtml, ownExportLines } from "@/test/edited-ttml";
import { wordAddress } from "@/test/word-address";
import { PARSERS } from "@/utils/lyrics-parsers";
import { setExpression } from "@/views/timeline/expression";

it("preserves other span attributes through editing, TTML and undo", () => {
  const line = PARSERS.ttml(
    '<tt xmlns="http://www.w3.org/ns/ttml"><body><div><p begin="0s" end="2s"><span begin="0s" end="2s" xmlns:bl="urn:other" bl:hint="kept">Hold</span></p></div></body></tt>',
  ).lines[0];
  const address = wordAddress(line, 0);
  const store = useProjectStore.getState;
  store().reset();
  store().restoreLyrics({ lines: [line] });
  store().clearHistory();
  store().commit(setExpression(address, "stretch"));
  const xml = exportedTtml(store().lines);
  expect(xml).toContain("https://betterlyrics.org/ttml/expression/v1");
  expect(xml).toContain(':stretch="0:0 0.45:1 1:0"');
  expect(xml).toContain('bl:hint="kept"');
  const attrs = roleWords(ownExportLines(store().lines)[0], "main")?.[0].passthrough?.attrs;
  expect(attrs?.some(([key]) => key.endsWith(":stretch"))).toBe(true);
  store().commit(setExpression(address, "clear"));
  expect(exportedTtml(store().lines)).not.toContain(":stretch=");
  store().undo();
  expect(exportedTtml(store().lines)).toBe(xml);
});
