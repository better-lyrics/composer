import { checkPayload, type Json } from "./payload";

// Stores the timing data Composer shares after a Unison submission: what
// auto-align gave each line next to the timing that was submitted. Used only
// to train future alignment models and to benchmark the current ones. One
// object per submission, under the Unison lyric id it describes.

// -- Types --------------------------------------------------------------------

/** The slice of Workers' R2Bucket this worker uses. */
interface TelemetryBucket {
  put: (key: string, value: string, options?: { httpMetadata?: { contentType?: string } }) => Promise<unknown>;
}

/** Workers' rate limiting binding. */
interface RateLimiter {
  limit: (options: { key: string }) => Promise<{ success: boolean }>;
}

interface Env {
  TELEMETRY: TelemetryBucket;
  POST_LIMITER: RateLimiter;
}

// -- Constants ----------------------------------------------------------------

const ROUTE = "/v1/timing";
const MAX_BODY_BYTES = 1024 * 1024;
const LOG_PREFIX = "[alignment-telemetry]";
const ALLOWED_ORIGIN = [
  /^https:\/\/composer\.betterlyrics\.org$/,
  /^https:\/\/[a-z0-9-]+\.dev\.composer\.betterlyrics\.org$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];

// -- Helpers ------------------------------------------------------------------

function isAllowedOrigin(origin: string | null): origin is string {
  return origin !== null && ALLOWED_ORIGIN.some((pattern) => pattern.test(origin));
}

function respond(status: number, origin: string | null, body?: string): Response {
  const headers = new Headers({ Vary: "Origin" });
  if (isAllowedOrigin(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "86400");
  }
  if (body !== undefined) headers.set("Content-Type", "text/plain;charset=utf-8");
  return new Response(body ?? null, { status, headers });
}

// Reads at most `max` bytes, so a lying or missing Content-Length can't make the worker buffer more.
async function readCapped(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (declared > max) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "unknown";
}

async function store(request: Request, env: Env, origin: string): Promise<Response> {
  if (!(await env.POST_LIMITER.limit({ key: clientIp(request) })).success) return respond(429, origin);
  const text = await readCapped(request, MAX_BODY_BYTES);
  if (text === null) return respond(413, origin, "payload too large");
  let body: Json;
  try {
    body = JSON.parse(text) as Json;
  } catch {
    return respond(400, origin, "invalid JSON");
  }
  const check = checkPayload(body);
  if (!check.ok) return respond(400, origin, `invalid payload: ${check.error}`);
  const { lyricId } = (body as { unison: { lyricId: number } }).unison;
  const receivedAt = new Date().toISOString();
  const key = `lyric/${lyricId}/${receivedAt}_${crypto.randomUUID()}.json`;
  const record = { receivedAt, payload: body };
  await env.TELEMETRY.put(key, JSON.stringify(record), { httpMetadata: { contentType: "application/json" } });
  return respond(204, origin);
}

// -- Handler ------------------------------------------------------------------

async function handle(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get("Origin");
  const { pathname } = new URL(request.url);
  if (pathname !== ROUTE) return respond(404, origin);
  if (!isAllowedOrigin(origin)) return respond(403, origin);
  if (request.method === "OPTIONS") return respond(204, origin);
  try {
    if (request.method === "POST") return await store(request, env, origin);
  } catch (error) {
    console.error(LOG_PREFIX, "request failed", request.method, error);
    return respond(500, origin);
  }
  return respond(405, origin);
}

// -- Exports ------------------------------------------------------------------

export { handle, MAX_BODY_BYTES };
export type { Env, TelemetryBucket };
