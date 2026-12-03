import { languageSourceFingerprint } from "@braccato/insync/language-fingerprint";
import type { LyricLine } from "@braccato/insync/line";
import { roleWords } from "@braccato/insync/line-track";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { newWordId } from "@braccato/insync/word-id";
import { createLanguageAutoRefresh } from "@/lib/language-auto-refresh";
import { useProjectStore } from "@/stores/project";
import { legacyLine, legacyWords } from "@/test/legacy-languages";

// -- Helpers -----------------------------------------------------------------

// The provider caches answers by text for the session, so every test uses its own lyrics.
function timedLine(id: string, words: string[], romanized: string[], romanizedFrom = words.join(" ")): LyricLine {
  const sourceFingerprint = languageSourceFingerprint(DEFAULT_SPLIT_CHARACTER, romanizedFrom);
  return legacyLine({
    id,
    agentId: "v1",
    text: words.join(" "),
    words: words.map((text, index) => ({
      id: newWordId(),
      text,
      sep: index < words.length - 1 ? " " : "",
      joinsNext: false,
      begin: index + 1,
      end: index + 2,
      transliteration: romanized[index],
    })),
    transliteration: {
      language: "ru-Latn",
      text: romanized.join("  "),
      segments: [],
      origin: "google",
      sourceFingerprint,
      alignmentStatus: "confirmed",
    },
    translations: {
      en: { language: "en", text: "Old translation", origin: "google", sourceFingerprint },
    },
  });
}

function lineById(id: string): LyricLine {
  const line = useProjectStore.getState().lines.find((candidate) => candidate.id === id);
  if (!line) throw new Error(`Missing line ${id}`);
  return line;
}

function romanizedWords(id: string): Array<string | undefined> {
  const line = lineById(id);
  return legacyWords(roleWords(line, "main"), line.languages)?.map((word) => word.transliteration) ?? [];
}

function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

const refreshers: Array<ReturnType<typeof createLanguageAutoRefresh>> = [];

function createRefresher() {
  const refresher = createLanguageAutoRefresh({ delayMs: 1000 });
  refreshers.push(refresher);
  return refresher;
}

function disposeRefreshers(): void {
  for (const refresher of refreshers.splice(0)) refresher.dispose();
}

// -- Exports ------------------------------------------------------------------

export { createRefresher, disposeRefreshers, gate, lineById, romanizedWords, timedLine };
