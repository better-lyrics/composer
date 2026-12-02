// The one payload shape the worker stores. Anything else is rejected, so a
// client bug can never smuggle extra fields (audio above all) into the bucket.
// Mirrors `TimingSharePayload` in Composer's src/domain/alignment/timing-share.ts.

// -- Types --------------------------------------------------------------------

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

interface Check {
  ok: boolean;
  error?: string;
}

// -- Constants ----------------------------------------------------------------

const SCHEMA_VERSION = 2;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const MAX_LINES = 2000;
const MAX_WORDS = 400;
const MAX_TEXT = 2000;
const MAX_SHORT = 200;
const MAX_SECONDS = 24 * 60 * 60;

const TOP_KEYS = new Set(["schemaVersion", "app", "unison", "ttmlSha256", "aligners", "lines"]);
const LINE_KEYS = new Set(["state", "text", "aligned", "final"]);
const TRACK_KEYS = new Set(["word", "bg"]);
const WORD_KEYS = new Set(["text", "begin", "end"]);
const APP_KEYS = new Set(["version", "commit"]);
const UNISON_KEYS = new Set(["lyricId", "kind"]);
const LINE_STATES = new Set(["h", "f", "u", "p"]);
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

function lineError(line: Json): string | null {
  if (!isObject(line) || !hasOnly(line, LINE_KEYS)) return "line has unknown fields";
  if (typeof line.state !== "string" || !LINE_STATES.has(line.state)) return "line state";
  if (!isText(line.text, MAX_TEXT)) return "line text";
  if (line.aligned !== null && !isTracks(line.aligned, isSpan)) return "line aligned";
  if (!isTracks(line.final, isWord)) return "line final";
  return null;
}

// -- Validation ---------------------------------------------------------------

function checkPayload(body: Json): Check {
  if (!isObject(body) || !hasOnly(body, TOP_KEYS)) return { ok: false, error: "unknown top-level fields" };
  if (body.schemaVersion !== SCHEMA_VERSION) return { ok: false, error: "schemaVersion" };
  const { app, unison } = body;
  if (!isObject(app) || !hasOnly(app, APP_KEYS)) return { ok: false, error: "app" };
  if (!isText(app.version, MAX_SHORT) || !isText(app.commit, MAX_SHORT)) return { ok: false, error: "app" };
  if (!isObject(unison) || !hasOnly(unison, UNISON_KEYS)) return { ok: false, error: "unison" };
  if (typeof unison.lyricId !== "number" || !Number.isSafeInteger(unison.lyricId) || unison.lyricId <= 0)
    return { ok: false, error: "unison lyricId" };
  if (typeof unison.kind !== "string" || !SEND_KINDS.has(unison.kind)) return { ok: false, error: "unison kind" };
  if (!isText(body.ttmlSha256, 64) || !SHA256_HEX.test(body.ttmlSha256)) return { ok: false, error: "ttmlSha256" };
  if (!isList(body.aligners, 20, (entry) => isText(entry, MAX_SHORT))) return { ok: false, error: "aligners" };
  const lines = body.lines;
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > MAX_LINES) return { ok: false, error: "lines" };
  for (const line of lines) {
    const error = lineError(line);
    if (error) return { ok: false, error };
  }
  return { ok: true };
}

// -- Exports ------------------------------------------------------------------

export { checkPayload };
export type { Json };
