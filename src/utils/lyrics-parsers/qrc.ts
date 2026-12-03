import type { Agent } from "@braccato/insync/agent";
import { DEFAULT_AGENTS } from "@braccato/insync/agent-colors";
import { agentIdAt, createPerformerAgents } from "@braccato/insync/agent-performer-agents";
import { type LineFields, lineFromFields } from "@braccato/insync/line-from-fields";
import { hasAnyTiming } from "@braccato/insync/line-predicates";
import { syllablesText } from "@braccato/insync/line-text";
import type { ProjectMetadata } from "@braccato/insync/metadata";
import { generateLineId, type ParseResult } from "@braccato/insync/parse-result";
import { type SpacedWord, spacedText, wordsFromSpaced } from "@braccato/insync/word-spaced-words";
import type { WordTiming } from "@braccato/insync/word-timing";
import { matchAllLineHeaders, matchAllWordTags, rawLyricContent, stripWordTags } from "@/domain/lyrics-file/qrc-syntax";
import {
  creditExtraKey,
  creditValue,
  decodeCredits,
  isCreditLine,
  isQrcTitleLine,
  isWritingCreditKey,
  MS_PER_SECOND,
  parseHeaderTags,
  readSingerMarker,
} from "@/utils/lyrics-parsers/qrc-metadata";
import { getSplitCharacter } from "@/utils/split-character";
import { parseXmlDocument } from "@/utils/xml-document";

// -- Constants ----------------------------------------------------------------

const DEFAULT_AGENT_NAME = DEFAULT_AGENTS[0].name;

// -- Types --------------------------------------------------------------------

// `text` is what the line displays, split characters and all. `plainText` is the
// same line as QQ wrote it, which is what every classifier reads.
interface QrcLine {
  begin: number;
  end: number;
  words: WordTiming[];
  text: string;
  plainText: string;
}

interface QrcLineBody {
  words: WordTiming[];
  residue: string;
}

interface QrcPartition {
  lines: LineFields[];
  metadata: Partial<ProjectMetadata>;
  agents?: Agent[];
}

// -- Helpers ------------------------------------------------------------------

function extractLyricContent(content: string): string {
  if (!content.includes("<QrcInfos")) return content;

  const parsed = parseXmlDocument(content);
  if (!parsed.ok) return rawLyricContent(content) ?? content;

  return parsed.doc.querySelector("[LyricContent]")?.getAttribute("LyricContent") ?? "";
}

// Sum in milliseconds before dividing: 35.42 + 0.938 is 36.358000000000004.
function toSeconds(beginMs: string, durationMs: string): { begin: number; end: number } {
  const begin = Number.parseInt(beginMs, 10);
  const duration = Number.parseInt(durationMs, 10);
  return { begin: begin / MS_PER_SECOND, end: (begin + duration) / MS_PER_SECOND };
}

// A word tag trails the word it times, so each word is the slice between the
// previous tag and this one. Whatever follows the last tag is the residue.
function parseWords(body: string): QrcLineBody {
  const words: SpacedWord[] = [];
  let cursor = 0;
  for (const match of matchAllWordTags(body)) {
    const { begin, end } = toSeconds(match[1], match[2]);
    words.push({ text: body.slice(cursor, match.index), begin, end });
    cursor = match.index + match[0].length;
  }
  return { words: wordsFromSpaced(words), residue: body.slice(cursor) };
}

function tokenizeLines(lyricContent: string): QrcLine[] {
  const headers = matchAllLineHeaders(lyricContent);
  const splitChar = getSplitCharacter();
  return headers.map((header, index) => {
    const bodyEnd = headers[index + 1]?.index ?? lyricContent.length;
    const body = lyricContent.slice(header.index + header[0].length, bodyEnd);
    const { begin, end } = toSeconds(header[1], header[2]);
    const { words, residue } = parseWords(body);
    // Text trailing the last tag has no timing of its own, so the line drops to
    // line timing rather than dropping that text.
    if (words.length === 0 || residue.trim().length > 0) {
      const text = stripWordTags(body).trim();
      return { begin, end, words: [], text, plainText: text };
    }
    return {
      begin,
      end,
      words,
      text: syllablesText(words, splitChar),
      plainText: spacedText(words),
    };
  });
}

// QQ writes a zero duration where it means "until whatever comes next", so a
// line or a final word that declares none runs to the next line in the document,
// and the last line of all runs to the end of the song.
function backfillZeroDurations(lines: QrcLine[], songEnd?: number): QrcLine[] {
  return lines.map((line, index) => {
    const nextBegin = lines[index + 1]?.begin ?? songEnd;
    if (nextBegin === undefined) return line;

    if (line.words.length === 0) {
      return line.end === line.begin && nextBegin > line.begin ? { ...line, end: nextBegin } : line;
    }

    const lastWord = line.words.at(-1);
    if (lastWord === undefined || lastWord.end !== lastWord.begin || nextBegin <= lastWord.begin) return line;
    return { ...line, words: [...line.words.slice(0, -1), { ...lastWord, end: nextBegin }] };
  });
}

function shiftQrcLine(line: QrcLine, offsetSeconds: number): QrcLine {
  const shift = (seconds: number) => Math.max(0, seconds + offsetSeconds);
  return {
    ...line,
    begin: shift(line.begin),
    end: shift(line.end),
    words: line.words.map((word) => ({ ...word, begin: shift(word.begin), end: shift(word.end) })),
  };
}

// -- QRC semantics ------------------------------------------------------------

// Peels the non-lyric content QQ mixes into the lyrics off in one walk: the
// credits block, the title line and the singer markers.
function partitionQrcLines(parsed: QrcLine[], headerMetadata: Partial<ProjectMetadata>): QrcPartition {
  const lines: LineFields[] = [];
  const creditsByKey = new Map<string, string>();
  const performerAgents = createPerformerAgents();
  const agents = performerAgents.agents;
  let currentAgentId = agentIdAt(0);

  for (const line of parsed) {
    if (line.text.length === 0) continue;

    if (isCreditLine(line.plainText)) {
      const value = creditValue(line.plainText);
      if (value.length > 0) {
        const key = creditExtraKey(line.plainText);
        const started = creditsByKey.get(key);
        // QQ wraps a credit list across two lines and can wrap mid-pair, so only the join decodes.
        creditsByKey.set(key, started ? `${started}/${value}` : value);
      }
      continue;
    }
    if (isQrcTitleLine(line.plainText, headerMetadata)) continue;

    const performers = readSingerMarker(line.plainText);
    if (performers !== null) {
      // Lines already emitted predate every marker, so they belong to an unnamed
      // voice rather than to the first singer the document happens to announce.
      if (agents.length === 0 && lines.length > 0 && DEFAULT_AGENT_NAME) {
        performerAgents.agentFor([DEFAULT_AGENT_NAME]);
      }
      currentAgentId = performerAgents.agentFor(performers).id;
      continue;
    }

    lines.push({
      id: generateLineId(),
      text: line.text,
      agentId: currentAgentId,
      ...(line.words.length > 0 ? { words: line.words } : { begin: line.begin, end: line.end }),
    });
  }

  const extra: Record<string, string> = { ...headerMetadata.extra };
  const songwriters = new Set<string>();
  for (const [key, creditList] of creditsByKey) {
    extra[key] = creditList;
    if (!isWritingCreditKey(key)) continue;
    for (const name of decodeCredits(creditList)) songwriters.add(name);
  }

  const metadata: Partial<ProjectMetadata> = { ...headerMetadata };
  if (songwriters.size > 0) metadata.songwriters = [...songwriters];
  if (Object.keys(extra).length > 0) metadata.extra = extra;
  return { lines, metadata, agents: agents.length > 0 ? agents : undefined };
}

// -- QRC Parser ---------------------------------------------------------------

function parseQrc(content: string, fallbackDuration?: number): ParseResult {
  const lyricContent = extractLyricContent(content);
  const header = parseHeaderTags(lyricContent);
  const tokenized = tokenizeLines(lyricContent);
  const shifted =
    header.offsetSeconds === 0 ? tokenized : tokenized.map((line) => shiftQrcLine(line, header.offsetSeconds));
  const parsed = backfillZeroDurations(shifted, fallbackDuration);
  const { lines, metadata, agents } = partitionQrcLines(parsed, header.metadata);

  const reconciledLines = lines.map((line) => lineFromFields(line, getSplitCharacter()));
  return {
    lines: reconciledLines,
    metadata,
    hasTimingData: reconciledLines.some(hasAnyTiming),
    agents,
    issues: [],
  };
}

// -- Exports ------------------------------------------------------------------

export { parseQrc };
