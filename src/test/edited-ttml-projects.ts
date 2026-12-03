import type { Agent } from "@braccato/insync/agent";
import { DEFAULT_AGENTS } from "@braccato/insync/agent-colors";
import type { LinkGroup } from "@braccato/insync/group";
import type { LineLanguage } from "@braccato/insync/language";
import { alignTrackToLine } from "@braccato/insync/language-align";
import { wholeLineSegments } from "@braccato/insync/language-manual-segments";
import type { LyricLine } from "@braccato/insync/line";
import { fieldsOfLine } from "@braccato/insync/line-from-fields";
import { lineText } from "@braccato/insync/line-text";
import type { ProjectMetadata } from "@braccato/insync/metadata";
import { DEFAULT_SPLIT_CHARACTER } from "@braccato/insync/split-character-text";
import { createGroup, createLine } from "@/test/factories";
import { legacyLine } from "@/test/legacy-languages";

// -- Types --------------------------------------------------------------------

interface EditedTtmlProject {
  name: string;
  lines: LyricLine[];
  groups: LinkGroup[];
  agents: Agent[];
  metadata: ProjectMetadata;
}

// -- Helpers ------------------------------------------------------------------

function withTransliteration(line: LyricLine, text: string): LyricLine {
  const track: LineLanguage = {
    language: "ja-Latn",
    main: { text, segments: wholeLineSegments(lineText(line, DEFAULT_SPLIT_CHARACTER), text) },
    origin: "manual",
    sourceFingerprint: `fp-${line.id}`,
  };
  return { ...line, ...alignTrackToLine(line, track, DEFAULT_SPLIT_CHARACTER) };
}

// -- Fixtures -----------------------------------------------------------------

function chorusSong(): EditedTtmlProject {
  return {
    name: "a chorus song with groups, singers, syllables and translations",
    lines: [
      createLine({ id: "lead-blank", text: "" }),
      legacyLine({
        ...fieldsOfLine(
          createLine({ id: "intro", text: "Hel|lo there", begin: 1, end: 2.5, agentId: "v1" }),
          DEFAULT_SPLIT_CHARACTER,
        ),
        translations: {
          es: { language: "es", text: "Hola a todos", origin: "manual", sourceFingerprint: "fp-intro" },
          fr: { language: "fr", text: "", origin: "manual", sourceFingerprint: "fp-intro" },
        },
      }),
      createLine({
        id: "verse",
        text: "Don't stop|ping",
        agentId: "v2",
        words: [
          { text: "Don't", sep: " ", begin: 2.5, end: 3, explicit: true },
          { text: "stop", begin: 3, end: 3.4, syllableGroupId: "s1" },
          { text: "ping", begin: 3.4, end: 4.0004, syllableGroupId: "s1" },
        ],
        backgroundText: "yeah",
        backgroundTextSource: "manual",
        backgroundWords: [{ text: "yeah", begin: 3.2, end: 3.9 }],
      }),
      legacyLine({
        ...fieldsOfLine(
          createLine({
            id: "chorus-1",
            text: "La la|la",
            begin: 4,
            end: 5,
            groupId: "g1",
            instanceIdx: 0,
            templateLineIdx: 0,
          }),
          DEFAULT_SPLIT_CHARACTER,
        ),
        translations: {},
      }),
      createLine({ id: "split-only", text: "|" }),
      createLine({
        id: "bridge",
        text: "Verse line",
        begin: 5,
        end: 6,
        backgroundText: "ooh",
        backgroundTextSource: "extraction",
      }),
      createLine({
        id: "chorus-2",
        text: "La la|la",
        begin: 7,
        end: 8,
        groupId: "g1",
        instanceIdx: 1,
        templateLineIdx: 0,
      }),
      createLine({ id: "spaces", text: "  " }),
      createLine({
        id: "outro",
        text: "End now",
        words: [
          { text: "End", sep: " ", begin: 8, end: 8.5 },
          { text: "now", begin: 8.5, end: 9 },
        ],
      }),
    ],
    groups: [
      createGroup({ id: "g1", label: "Chorus", templateVersion: 2, sharesTiming: true, ownTimingInstances: [1] }),
    ],
    agents: [
      { id: "v1", type: "person", name: "Ana" },
      { id: "v2", type: "group" },
    ],
    metadata: {
      title: "Chorus song",
      artists: ["Ana", ""],
      album: "Album",
      duration: 0,
      songwriters: ["Cara"],
      language: "en",
      extra: { mood: "calm" },
    },
  };
}

function transliteratedSong(): EditedTtmlProject {
  return {
    name: "a transliterated song with repeated lines and mixed sync",
    lines: [
      legacyLine({
        ...fieldsOfLine(
          withTransliteration(createLine({ id: "greeting", text: "こんにちは", begin: 1, end: 2 }), "konnichiwa"),
          DEFAULT_SPLIT_CHARACTER,
        ),
        translations: {
          en: { language: "en", text: "Hello", origin: "google", sourceFingerprint: "fp-greeting", stale: true },
        },
      }),
      withTransliteration(
        createLine({
          id: "farewell",
          text: "さよ|なら",
          words: [
            { text: "さよ", begin: 2, end: 2.5, syllableGroupId: "s2" },
            { text: "なら", begin: 2.5, end: 3, syllableGroupId: "s2" },
          ],
        }),
        "sayonara",
      ),
      createLine({
        id: "oh-1",
        text: "Oh oh",
        begin: 3,
        end: 4,
        backgroundText: "ah",
        groupId: "g2",
        instanceIdx: 0,
        templateLineIdx: 0,
      }),
      createLine({ id: "oh-2", text: "Oh oh", begin: 4, end: 5, groupId: "g2", instanceIdx: 1, templateLineIdx: 0 }),
      createLine({ id: "gap", text: "" }),
      createLine({ id: "last", text: "Mata ne", begin: 6, end: 7 }),
    ],
    groups: [createGroup({ id: "g2", label: "Hook", templateVersion: 1, sharesTiming: true })],
    agents: DEFAULT_AGENTS,
    metadata: { title: "Transliterated song", artists: ["Ken"], album: "", duration: 0, language: "ja" },
  };
}

const EDITED_TTML_PROJECTS: readonly (() => EditedTtmlProject)[] = [chorusSong, transliteratedSong];

// -- Exports ------------------------------------------------------------------

export type { EditedTtmlProject };
export { EDITED_TTML_PROJECTS };
