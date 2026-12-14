import { describe, expect, it } from "vitest";
import { type Env, handle, MAX_BODY_BYTES, type TelemetryBucket } from "./handler";

// -- Fakes --------------------------------------------------------------------

// An in-memory stand-in for the R2 binding, a Cloudflare service.
function memoryBucket(): TelemetryBucket & { objects: Map<string, string> } {
  const objects = new Map<string, string>();
  return {
    objects,
    put: async (key, value) => {
      objects.set(key, value);
    },
  };
}

function env(allow = true): Env & { bucket: ReturnType<typeof memoryBucket> } {
  const bucket = memoryBucket();
  return { TELEMETRY: bucket, POST_LIMITER: { limit: async () => ({ success: allow }) }, bucket };
}

// -- Fixtures -----------------------------------------------------------------

const ORIGIN = "https://composer.betterlyrics.org";
const URL_BASE = "https://composer-alignment-telemetry.example.workers.dev/v1/timing";

function payload(): Record<string, unknown> {
  return {
    schemaVersion: 3,
    app: { version: "3.6.2", commit: "abc1234" },
    unison: { lyricId: 4242, kind: "new" },
    ttmlSha256: "b".repeat(64),
    aligners: ["3.6.2 hubertfa-v007 sha256:abc"],
    agents: ["gpt-6.3-astra via Codex"],
    audio: { seconds: 201.4, source: "youtube" },
    lines: [
      {
        state: "f",
        text: "hello",
        aligned: { word: [[1, 1.4]], bg: [] },
        runs: { word: { aligner: 0, given: [0.9, 1.6], fellBack: false }, bg: null },
        final: { word: [{ text: "hello", begin: 1.05, end: 1.4 }], bg: [] },
      },
      {
        state: "h",
        text: "tapped",
        aligned: null,
        runs: { word: null, bg: null },
        final: { word: [{ text: "tapped", begin: 2, end: 3 }], bg: [] },
      },
      {
        state: "a",
        text: "agent",
        aligned: null,
        runs: { word: null, bg: null },
        final: { word: [{ text: "agent", begin: 4, end: 5 }], bg: [] },
      },
    ],
  };
}

// What Composer sent before the audio and run fields.
function payloadV2(): Record<string, unknown> {
  const { audio: _audio, agents: _agents, ...rest } = payload();
  const lines = (rest.lines as Record<string, unknown>[]).map(({ runs: _runs, ...line }) => line);
  return { ...rest, schemaVersion: 2, lines };
}

function post(body: string, origin: string | null = ORIGIN): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  return new Request(URL_BASE, { method: "POST", headers, body });
}

// -- Tests --------------------------------------------------------------------

describe("alignment timing worker", () => {
  it("stores a valid payload under its Unison lyric id", async () => {
    const e = env();
    const submission = payload();
    const lines = submission.lines as Record<string, unknown>[];
    lines.push({ ...lines[2], state: "A" }, { ...lines[0], state: "F" });
    const response = await handle(post(JSON.stringify(submission)), e);
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    const [[key, value]] = [...e.bucket.objects];
    expect(key).toMatch(/^lyric\/4242\/\d{4}-\d{2}-\d{2}T[\d:.]+Z_[0-9a-f-]{36}\.json$/);
    expect(JSON.parse(value).payload).toEqual(submission);
  });

  it("still takes version 2 from a client that has not updated, without the newer fields", async () => {
    const e = env();
    expect((await handle(post(JSON.stringify(payloadV2())), e)).status).toBe(204);
    expect((await handle(post(JSON.stringify({ ...payloadV2(), audio: null })), e)).status).toBe(400);
    expect(e.bucket.objects.size).toBe(1);
  });

  it("rejects fields outside the schema, such as audio", async () => {
    const e = env();
    const withAudio = { ...payload(), audio: "UklGRg==" };
    const lineWithSamples = payload();
    (lineWithSamples.lines as Record<string, unknown>[])[0].samples = [0.1, 0.2];
    expect((await handle(post(JSON.stringify(withAudio)), e)).status).toBe(400);
    expect((await handle(post(JSON.stringify(lineWithSamples)), e)).status).toBe(400);
    expect((await handle(post("not json"), e)).status).toBe(400);
    expect(e.bucket.objects.size).toBe(0);
  });

  it("refuses a body over the size cap", async () => {
    const e = env();
    const big = JSON.stringify({ ...payload(), padding: "x".repeat(MAX_BODY_BYTES) });
    expect((await handle(post(big), e)).status).toBe(413);
    expect(e.bucket.objects.size).toBe(0);
  });

  it("only answers Composer's origins", async () => {
    const e = env();
    const body = JSON.stringify(payload());
    expect((await handle(post(body, "https://evil.example"), e)).status).toBe(403);
    expect((await handle(post(body, null), e)).status).toBe(403);
    expect((await handle(post(body, "https://pr-12.dev.composer.betterlyrics.org"), e)).status).toBe(204);
    expect((await handle(post(body, "http://localhost:5173"), e)).status).toBe(204);
  });

  it("answers 429 when rate limited", async () => {
    const e = env(false);
    expect((await handle(post(JSON.stringify(payload())), e)).status).toBe(429);
    expect(e.bucket.objects.size).toBe(0);
  });
});
