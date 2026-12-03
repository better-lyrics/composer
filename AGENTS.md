# AGENTS.md

Operating notes for AI agents working in this repo.

## Toolchain

- Node 24 and pnpm 10, matching CI. Use `pnpm` only, never `npm` or `yarn`.
- React 19, Vite (through `vite-react-ssg`), TypeScript, Tailwind v4 (CSS theme in `src/index.css`, no
  config file), Zustand, Motion.
- Formatting and linting are Biome only.

## Verification gates

Run these before claiming work is done. CI runs the same checks:

```bash
pnpm typecheck        # tsc -b
pnpm test:unit        # Vitest, jsdom
pnpm test:component   # Vitest browser mode, Playwright Chromium
pnpm jscpd            # duplication check
pnpm lint:fix         # Biome lint + format; rewrites files in place
```

`pnpm test` runs both test projects. `pnpm knip` reports unused exports, dependencies and files: an
export with no importer is either dead or a duplicate of something that already exists.

Use the package scripts, not `pnpm exec vitest` or `npx vitest`. Run a failing suite once and read
the failure. Do not re-run it hoping for green.

## Testing

Composer is test-driven where it counts and test-light everywhere else. The suite exists to catch
the failures that hurt users: lost or corrupted projects, wrong TTML, broken sync, broken timeline
editing, broken undo, broken import and export. It does not exist to restate the implementation.

### Fewer tests by default

**Adding coverage is not part of "finishing" a change.** Ship the change, run the gates, and leave
the suite alone unless one of these is true:

- The maintainer asked for a test.
- You are fixing a bug whose cause was a non-obvious logic error. One test pins that exact
  regression, named `it("regression: ...")`.
- You are adding or changing logic on a core surface (persistence, history, TTML and lyrics parsing
  or writing, sync gestures, shared group timing, timeline geometry, word alignment) where the
  invariant cannot be confirmed by reading the function.

Never write a test for: presentational components, static pages, help or guide content, copy,
settings rows that only bind a store value, animations or visual polish, thin wrappers and
delegation, constants and config plumbing, anything `tsc` already proves, or an expected value you
got by running the code.

If you think something needs coverage and it does not clearly fit above, say what you would assert
and why in your summary, and let the maintainer decide. Do not write it speculatively.

### Test first when you do test

When a change qualifies for a test, write the test before the fix or the feature:

1. Write the test and run it. It must fail, and fail for the reason you expect, not because of a
   typo or a bad import.
2. Write the minimum code that makes it pass.
3. Run it again, then run the gates.

A bug fix starts from a reproduction. If the bug qualifies for a regression test, that test is the
reproduction. If it does not, reproduce it in the running app before you change
code. A fix for a bug nobody reproduced is a guess.

### How to write one

- Prefer a unit test (`*.test.ts`, jsdom) over a browser test. If the logic behind a component
  matters, move it into a pure function under `src/domain/` and unit test that.
- Browser tests (`*.browser.test.tsx`, colocated with the component) are slow and the main source of
  flakes. Use them only when a failure means a broken core user flow. One test per behaviour, never a
  matrix of cases.
- Extend the nearest existing test file before creating a new one. Prefer one assertion that states
  the invariant over a table of cases that enumerate the implementation.
- No mocks of project code. Use real parsers, real stores and real data. `fake-indexeddb` stands in
  for IndexedDB. Mock only outbound network calls to third-party services.
- Shared helpers live in `src/test/` (`render`, `stores`, `factories`, `frame-steps`, and others).
  Import `render` from `@/test/render`, never from `vitest-browser-react` directly.
- No fixed delays in browser tests. Wait with `expect.poll` or `expect.element`.

### Failing and flaky tests

A failing test is a signal. Never delete it, skip it, or change its assertion to match new behaviour
unless the behaviour changed on purpose and you can say why. Find the cause in production code first.

A flaky test on a core flow gets a root-cause fix. A flaky test on a non-core surface gets deleted,
after the maintainer agrees.

## Guard tests

The tests in `src/test/*.test.ts` are architecture guards. They scan the source and fail CI when a
rule is broken. If one fails, change your code to satisfy it. Do not weaken the guard or add your
file to its allowlist without the maintainer's approval.

- `no-inline-derivations`: line, word and instance concepts (timing bounds, "is synced", instance
  membership) are derived only by the modules in `src/domain/`. Call them, do not re-derive inline.
- `domain-isolation`: `src/domain/` never imports from stores, views, hooks, pages, ui or audio.
- `store-history-single-path`, `store-pending-snapshot`: undo history has one write path. A store
  write that skips history must mark the pending snapshot. History entries are built only in
  `snapshotEntry` and frozen with `deepFreeze` in every build, with no environment switch.
- `frame-loop-ownership`, `frame-loop-wiring-complete`: animation frames go through
  `src/lib/frame-loop.ts`, never raw `requestAnimationFrame`. A new store must be wired into the
  frame loop.
- `timeline-scroll-ownership`: the Timeline scroll position is read and written only through
  `views/timeline/view-scroll.ts`.
- `performance-ownership`: per-edit and per-frame work goes through its owner. History never
  deep-copies state, effective lines and the grouping scan are derived only by their owners,
  every Timeline frame callback that writes a style is declared, `::selection` and `::highlight()`
  live only in `src/index.css`, and nothing inherits a non-inherited property explicitly.
- `per-frame-work`: Timeline frame callbacks never query every word block; they read boxes through
  `views/timeline/word-block-boxes.ts`. The preview container glow colour stays above 0 and below
  0.5/255 alpha.
- `stored-media`: a module that opens an IndexedDB object store never reads a file into an
  `ArrayBuffer`.
- `timeline-subscriptions`: Timeline rows and per-row hooks never subscribe to the whole selection
  or the whole store, and only listed files subscribe to `zoom` or the scroll position.
- `tab-visibility-ownership`: tab panels read visibility only through `useIsActiveTab`.
- `file-size-budget`: source files stay under 300 lines. Split the file instead of growing it.
- `one-concept-one-regex`: a regex literal is declared in one file only.
- `button-primitives`, `download-owner`, `pluralize-owner`, `no-raw-settings-references`: use the
  existing primitive (button components, download helper, `pluralize`, `SettingLink`) instead of a
  hand-rolled copy.
- `insync-boundary`: the app imports the lyric model only as `@braccato/insync/<file>`. The model
  lives in the braccato repo, and its own guards (imports, file size) run there.

The rule behind all of them: every concept has one owner. Search for the existing implementation
before writing a new one.

## Code conventions

- Path aliases (`@/...`), named imports only, no barrel files.
- No `any`, `@ts-ignore` or `@ts-expect-error`.
- Comments are rare and explain why, never what. No commented-out code.
- No empty `catch` blocks. Log with context.
- Keyboard shortcuts are registered in `src/stores/shortcut-registry.ts` and stay remappable.
- No native `<select>` in app UI. Use `ui/select.tsx`.
- Never set `innerHTML`.
- No em dashes in code, copy or commit messages.
- Commit messages are one line: `type: brief description` (for example `fix: timing offset`).
- Media in IndexedDB is stored as a `File` or `Blob`, never an `ArrayBuffer`: Chromium caps one
  value at 127 MiB. Read its size with `storedDataBytes` (`domain/storage/stored-data.ts`).

## Settings

A setting is a cost: one more decision for every user and one more state to test. Ship a good
default first.

- Add a setting only when people with real, different workflows need different behaviour and no
  single default serves both. Prefer, in order: a default that fits most people; a control where the
  feature lives (a header latch, a popover row), persisted from day one; a Settings row.
- A control that lives on the feature does not also need a Settings row, unless the row sets the
  default for new projects or sessions, or the control hides the feature and the row is the only way
  to bring it back.
- Never add a setting to avoid a design decision, or to keep a behaviour nobody asked to keep.
- Every setting is a catalog entry in `src/stores/settings-catalog-entries-<section>.ts`. Labels,
  descriptions, sections and groups are read from the catalog everywhere (`SettingLink`, search,
  Changed). Never hand-write a setting label in copy. Labels describe the on state.
- Sections, in sidebar order: App (General, Theme, Shortcuts, Confirmations, Unison), Editing (Lyrics,
  Playback, Sync & Timing, Timeline, Snap, Spectrum), System (Save & Storage, Models, Advanced). Put
  a setting in the section named after the feature it changes. Anything about a downloaded model
  goes in Models.
- Keep a section under 15 rows. Past that, split it by feature instead of adding more groups.
- Every "Don't ask again" choice must be reversible from Confirmations.
- Changed is derived (`changedSettingIds`), never stored. Model files are listed and removed only
  through `src/lib/model-files.ts`.

## Performance

The Timeline renders hundreds of word blocks, several canvases and a playhead that moves every
frame. Small mistakes there show up as lag on slower machines, so these rules hold for every change
that touches it:

- Subscribe to a store value only when the render output uses it. Fast values (`zoom`, playback
  time, scroll position) are read with `getState()` inside handlers and frame callbacks.
- Pass stable callbacks into memoized rows and blocks. An inline closure per row turns one zoom step
  into a re-render of every row.
- Never measure text or read layout during render.
- Frame callbacks (`lib/frame-loop.ts`) do every layout read in the `read` phase and every write in
  the `write` phase. Query the DOM once per frame, write a style only when its value changed, and
  never force a reflow (`void el.offsetWidth`).
- A new style written every frame inside the Timeline is listed in
  `views/timeline/playback-style-mutation.ts`, or OverlayScrollbars re-measures layout every frame.
- `patches/overlayscrollbars@2.17.0.patch` drops OverlayScrollbars' `noContent > *` rule. Chrome
  restyles every Timeline row on each OverlayScrollbars update while that rule exists. Carry the
  patch forward on every OverlayScrollbars upgrade.
- WaveSurfer must never redraw the whole song. `views/timeline/waveform-window.ts` owns its width
  and scroll; change zoom with `ws.setOptions`, never by rebuilding the instance.
- Heavy tab panels mount on their first visit. Do not pre-render long lists or code views in a
  hidden `<Activity>`.
- Work per edit must not grow faster than linear in line count. A derivation over every line is
  cached by line identity (`@braccato/insync/memo-by-identity`), never recomputed per edit.
- A selection, step or cursor change re-renders only the rows it touches. A row or a per-row hook
  subscribes with a selector that returns its own primitive, never the whole selection.
- A hidden tab panel renders nothing new. Gate on `hooks/use-is-active-tab.ts`.
- Long lists and code views are windowed. A windowed list stays mounted while its tab is hidden:
  take its scroll parent from `hooks/use-scroll-parent.ts`, which never clears it.
- Undo history shares unchanged objects between steps, and entries are frozen in every build. Never
  write to an object that came from the project store. Build a new one.
- Keep `::selection` and `::highlight()` rules in `src/index.css`, scoped away from animated parts.
  In Chromium, an animated element that matches a global highlight rule restyles its whole subtree
  on every animation tick. The `::selection` rule excludes words, rows and Braccato's animated parts.
- Never inherit a non-inherited property explicitly (`rounded-[inherit]`, `border-radius: inherit`)
  on anything whose parent restyles often. The child restyles with its parent; on Timeline words
  that was every zoom step. Share a custom property instead (`--word-radius`).
- Word block boxes for the playhead mask, lights and label pins come from
  `views/timeline/word-block-boxes.ts`, in content coordinates, re-read after a DOM mutation under
  the scroll container or when a sentinel block moves. Never query or measure every block in a frame
  callback.
- `views/timeline/waveform-data-cache.ts` keeps the decoded waveform across tab returns. WaveSurfer
  rescales peaks above 1 in place; the cache works around it with a power-of-two scale and
  `barHeight`. Its unit test runs WaveSurfer's own drawing code, so run `waveform-data-cache.test.ts`
  and `timeline-waveform.cache.browser.test.tsx` on every WaveSurfer upgrade.
- Data kept for hidden tabs (spectrum analysis, waveform peaks) is released when the editor closes,
  through `views/timeline/release-timeline-caches.ts`. A new cache that outlives a tab joins it.
- The preview theme keeps the container glow colour near invisible (alpha above 0, below 0.5/255),
  so Braccato skips glow work on short words. At 0 the glow on long words stops animating.
- Removing layout reads from frame callbacks does not cut forced style; find what dirties style
  (main-thread transitions).
- Measure against a master build with interleaved runs, at the display size you ship for. Main
  thread frame times do not show GPU drops: check presented frames for anything that draws.

To show a Timeline change is not slower, profile it at 4x CPU throttling: zoom with the buttons and
with a fast Ctrl+wheel burst in both directions, scroll, and play. Compare against a master build.
Profiling scripts and perf tooling stay local and are never committed.

## Pull requests

If an AI agent wrote or substantially wrote the change, say so in the PR description, naming the
model and the person it is acting for:

> Opened by `<model name>` working on behalf of `@<github-handle>`.

Both are placeholders. Fill in the model that actually wrote the change and the GitHub handle of the
person it is acting for. Keep the line even when the human reviews and amends the work.
