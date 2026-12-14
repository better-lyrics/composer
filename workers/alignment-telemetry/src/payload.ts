// The payload shapes the worker stores. Anything else is rejected, so a
// client bug can never smuggle extra fields (audio above all) into the bucket.
// Mirrors `TimingSharePayload` in Composer's src/domain/alignment/timing-share.ts.

// -- Types --------------------------------------------------------------------

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

interface Check {
  ok: boolean;
  error?: string;
}

// -- Constants ----------------------------------------------------------------

// Version 2 clients (Composer before the audio and run fields) keep sending until they update.
const SCHEMA_VERSIONS = new Set([2, 3]);
const SHA256_HEX = /^[0-9a-f]{64}$/;
const MAX_LINES = 2000;
const MAX_WORDS = 400;
const MAX_TEXT = 2000;
const MAX_SHORT = 200;
const MAX_SECONDS = 24 * 60 * 60;

const MAX_ALIGNERS = 20;

const TOP_KEYS = new Set(["schemaVersion", "app", "unison", "ttmlSha256", "aligners", "lines"]);
// Agents that timed lines over MCP; Composer sends it since agents could time lyrics, and older clients leave it out.
const TOP_KEYS_V3 = new Set([...TOP_KEYS, "audio", "agents"]);
const LINE_KEYS = new Set(["state", "text", "aligned", "final"]);
const LINE_KEYS_V3 = new Set([...LINE_KEYS, "runs"]);
const RUN_KEYS = new Set(["aligner", "given", "fellBack"]);
const AUDIO_KEYS = new Set(["seconds", "source"]);
const AUDIO_SOURCES = new Set(["file", "youtube"]);
const TRACK_KEYS = new Set(["word", "bg"]);
const WORD_KEYS = new Set(["text", "begin", "end"]);
const APP_KEYS = new Set(["version", "commit"]);
const UNISON_KEYS = new Set(["lyricId", "kind"]);
const LINE_STATES = new Set(["h", "f", "u", "p", "a", "A", "F"]);
const SEND_KINDS = new Set(["new", "update", "suggest"]);

// -- Helpers ------------------------------------------------------------------

function isObject(value: Json | undefined): value is { [key: string]: Json } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnly(value: { [key: string]: Json }, keys: ReadonlySet<string>): boolean {
  return Object.keys(value).every((key) => keys.has(key));
}

function isText(value: Json | undefined, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

function isSeconds(value: Json | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= MAX_SECONDS;
}

function isList(value: Json | undefined, max: number, item: (entry: Json) => boolean): boolean {
  return Array.isArray(value) && value.length <= max && value.every(item);
}

function isSpan(value: Json): boolean {
  return Array.isArray(value) && value.length === 2 && isSeconds(value[0]) && isSeconds(value[1]);
}

function isWord(value: Json): boolean {
  return (
    isObject(value) &&
    hasOnly(value, WORD_KEYS) &&
    isText(value.text, MAX_SHORT) &&
    isSeconds(value.begin) &&
    isSeconds(value.end)
  );
}

function isTracks(value: Json | undefined, item: (entry: Json) => boolean): boolean {
  return (
    isObject(value) &&
    hasOnly(value, TRACK_KEYS) &&
    isList(value.word, MAX_WORDS, item) &&
    isList(value.bg, MAX_WORDS, item)
  );
}

function isRun(value: Json | undefined): boolean {
  if (value === null) return true;
  if (!isObject(value) || !hasOnly(value, RUN_KEYS) || typeof value.fellBack !== "boolean") return false;
  const { aligner } = value;
  const stamped = typeof aligner === "number" && Number.isInteger(aligner) && aligner >= 0 && aligner < MAX_ALIGNERS;
  return (aligner === null || stamped) && value.given !== undefined && isSpan(value.given);
}

function isRuns(value: Json | undefined): boolean {
  return isObject(value) && hasOnly(value, TRACK_KEYS) && isRun(value.word) && isRun(value.bg);
}

// The audio's length and where it came from; `hasOnly` keeps the audio itself out.
function isAudio(value: Json | undefined): boolean {
  if (value === null) return true;
  if (!isObject(value) || !hasOnly(value, AUDIO_KEYS)) return false;
  if (!isSeconds(value.seconds) || value.seconds <= 0) return false;
  return typeof value.source === "string" && AUDIO_SOURCES.has(value.source);
}

function lineError(line: Json, v3: boolean): string | null {
  if (!isObject(line) || !hasOnly(line, v3 ? LINE_KEYS_V3 : LINE_KEYS)) return "line has unknown fields";
  if (typeof line.state !== "string" || !LINE_STATES.has(line.state)) return "line state";
  if (!isText(line.text, MAX_TEXT)) return "line text";
  if (line.aligned !== null && !isTracks(line.aligned, isSpan)) return "line aligned";
  if (v3 && !isRuns(line.runs)) return "line runs";
  if (!isTracks(line.final, isWord)) return "line final";
  return null;
}

// -- Validation ---------------------------------------------------------------

function checkPayload(body: Json): Check {
  if (!isObject(body)) return { ok: false, error: "unknown top-level fields" };
  if (typeof body.schemaVersion !== "number" || !SCHEMA_VERSIONS.has(body.schemaVersion))
    return { ok: false, error: "schemaVersion" };
  const v3 = body.schemaVersion === 3;
  if (!hasOnly(body, v3 ? TOP_KEYS_V3 : TOP_KEYS)) return { ok: false, error: "unknown top-level fields" };
  const { app, unison } = body;
  if (!isObject(app) || !hasOnly(app, APP_KEYS)) return { ok: false, error: "app" };
  if (!isText(app.version, MAX_SHORT) || !isText(app.commit, MAX_SHORT)) return { ok: false, error: "app" };
  if (!isObject(unison) || !hasOnly(unison, UNISON_KEYS)) return { ok: false, error: "unison" };
  if (typeof unison.lyricId !== "number" || !Number.isSafeInteger(unison.lyricId) || unison.lyricId <= 0)
    return { ok: false, error: "unison lyricId" };
  if (typeof unison.kind !== "string" || !SEND_KINDS.has(unison.kind)) return { ok: false, error: "unison kind" };
  if (!isText(body.ttmlSha256, 64) || !SHA256_HEX.test(body.ttmlSha256)) return { ok: false, error: "ttmlSha256" };
  if (!isList(body.aligners, MAX_ALIGNERS, (entry) => isText(entry, MAX_SHORT)))
    return { ok: false, error: "aligners" };
  if (v3 && !isAudio(body.audio)) return { ok: false, error: "audio" };
  if (body.agents !== undefined && !isList(body.agents, MAX_ALIGNERS, (entry) => isText(entry, MAX_SHORT)))
    return { ok: false, error: "agents" };
  const lines = body.lines;
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > MAX_LINES) return { ok: false, error: "lines" };
  for (const line of lines) {
    const error = lineError(line, v3);
    if (error) return { ok: false, error };
  }
  return { ok: true };
}

// -- Exports ------------------------------------------------------------------

export { checkPayload };
export type { Json };
