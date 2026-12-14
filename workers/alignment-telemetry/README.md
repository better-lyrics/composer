# Alignment timing worker

Stores the timing data Composer shares after a Unison submission, in a private R2 bucket. The data is used only
to train future lyric-alignment models and to benchmark how the current ones perform.

When "Share timing data to improve auto-align" is checked above the submit button in Export's Unison card (on by
default, shown only for projects with auto-aligned lines), Composer sends one payload after Unison accepts a new
lyric, an update or a suggestion. The payload (`src/payload.ts`, built by `src/domain/alignment/timing-share.ts`)
holds, for every exported line, its text, the timing auto-align gave it (read back from the project's alignment
fingerprints), the submitted timing and the line's review state. With it: the Unison lyric id and kind of
submission, the Composer version and commit, the aligner stamps, and a SHA-256 of the submitted TTML. Only
production builds send.

Schema version 3 adds, per line, the run that gave each track its aligned timing (`runs`): the span the aligner was
given, whether it fell back to an even split, and which of the aligner stamps timed it. A track has no run when it was timed by hand, took
a linked line's timing, or was aligned before Composer kept runs. It also adds `audio`: the length of the loaded
audio in seconds and whether it is a file or from YouTube, never the audio or its name. The worker still takes
version 2 from clients that have not updated. Deploy the worker before a Composer release that raises the version,
or that release's payloads are rejected.

Version 3 payloads can also carry `agents`, a list of the AI agents that timed lines over MCP. Each agent reports
its model, version and harness.

Each line's `state` matches its letter in `composer:aligned`. For agent timing, the letters are case-sensitive.

- `a` means the line still has the agent's timing and has no recorded playback covering the line.
- `A` means someone played through the line and kept the agent's timing.
- `F` means a person changed the timing after the agent, even if Auto-align never ran on that line.

Older clients used `a` for both playback states and `f` or `h` for subsequent edits. Deploy the worker before
releasing a client that sends `A` or `F`, since the previous worker rejects unknown states.

It is a separate Wrangler project from Composer's static assets (the root `wrangler.jsonc`), on its own account.

## Endpoint

`POST /v1/timing`: one JSON payload, at most 1 MiB. Unknown fields anywhere are rejected. Stored as
`lyric/<lyricId>/<receivedAt>_<uuid>.json`, so every submission for a song sits under one prefix.

It answers only Composer's origins: `https://composer.betterlyrics.org`, `https://*.dev.composer.betterlyrics.org`
and `http://localhost` / `http://127.0.0.1` on any port. POST is rate limited per IP (20 a minute) with a Workers
rate limiting binding. Workers observability is off so client IPs are not kept in logs.

## Deployed

- Worker: `composer-alignment-telemetry` on the "Adalie account" (`f5dbfc5cf299cd799bf49f258675f82b`)
- URL: `https://composer-alignment-telemetry.dacubeking.workers.dev`
- Bucket: `composer-alignment-telemetry` (private, no r2.dev URL), bound as `TELEMETRY`

## Setup, redeploy and download

From this directory, logged in to that account with `npx wrangler login`:

```bash
npx wrangler r2 bucket create composer-alignment-telemetry   # once
npx wrangler deploy
npx wrangler r2 object get composer-alignment-telemetry/lyric/<lyricId>/<file>.json --remote
```

For bulk export, point `rclone` (or any S3 client) at the bucket with an R2 API token. The handler tests run with
Composer's unit tests (`pnpm test:unit`).
