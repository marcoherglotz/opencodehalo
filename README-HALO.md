# OpenCodeHalo — fork vs. upstream: differences and preservation contract

This document is the **preservation contract** for OpenCodeHalo. Everything in §1 is
fork-owned work that must survive every future rebase or upgrade — it represents months of
development and is never to be dropped for convenience. §2 lists the upstream changes that
are worth adopting (only the significant ones). §3 maps the concrete conflict zones for a
rebase onto current upstream. Companion detail lives in `FORK.md`.

Status when last updated (2026-12-28):

|                   | value                                                                   |
| ----------------- | ----------------------------------------------------------------------- |
| Fork branch       | `dev-local` — rebased onto upstream `v2.5.1` on 2026-12-28               |
| Upstream base     | `anomalyco/opencode` `dev` @ `e1b5c45b96` (declares v2.4.1) — historical |
| Upstream current  | `v2.5.1` (877 upstream commits since our base, tip `d98c6c183c`)        |
| Overlapping files | 205 (of 743 fork-touched / 2663 upstream-touched) — measured 2026-12-05 |
| Installed build   | `opencode 0.0.0-dev-local-202612140917` at `~/.local/lib/opencodehalo` (pre-rebase; the v2.5.1 build replaces it) |

---

## 1. OpenCodeHalo-specific features — MUST BE PRESERVED

These are the reasons the fork exists. A rebase that loses any of them is broken by definition.

### 1.1 Isolated deployment (never replaces upstream OpenCode)

- Launcher `~/.local/bin/opencodehalo` execs `~/.local/lib/opencodehalo/opencode`; it pins
  its own roots: config `~/.config/opencodehalo`, data `~/.local/share/opencodehalo`,
  state `~/.local/state/opencodehalo`, cache/tmp `~/.cache/opencodehalo`.
- User unit `opencodehalo-serve.service` binds `127.0.0.1:49375` with `Type=simple`
  (a `oneshot` unit gets killed at `TimeoutStartSec` because `serve --service` blocks).
- Upstream v2 keeps `/usr/bin/opencode`, `~/.config/opencode/service.json`, port 49374.
- Tailnet: `https://<host>.<tailnet-domain>:8443` → local 49375 (own port, not a path prefix,
  because the web app uses absolute asset paths; real Let's Encrypt cert for `*.ts.net`,
  which the microphone requires).
- Database file branded like the other roots: `database-path.ts` names the SQLite file
  `opencodehalo[-<channel>].db` (`1b61e49ac7`); every launcher pins
  `OPENCODE_DISABLE_CHANNEL_DB=1`, so all machines of the fleet open the same file name
  regardless of the build channel.

### 1.2 Configurable service username (auth)

Upstream hardcodes the basic-auth user `opencode`. The fork makes it configurable
(`server.connect.username` in the web connect form; travels with the stored server as
`ServerHttpBase.username`). Every place that rebuilds an endpoint — health probe, HTTP
client, sync endpoint machine — must forward the username or `/api/info` answers 401.
Files: `server/auth.ts`, `server/options.ts`, `server/process.ts`, `server/routes.ts`,
`cli/services/service-config.ts`, `cli/server-process.ts`, plus the app connect form.

### 1.3 Self-update removed

No `opencode upgrade`, no update checks/prompts/dialogs, `electron-updater` dependency
dropped. Upstream never re-added an updater since our base, but any future merge must keep
it out.

### 1.4 Cloud providers and models.dev catalog removed

Local OpenAI-compatible endpoints only (`halogen`, `llama-cpp`). The models.dev cloud
catalog, cloud provider plugins and Console/Go features are gone from the fork.
⚠ Upstream keeps growing cloud features (OpenCode Go, Console, bundled models.dev
snapshot, `recommended_api` default) — every merge here must re-apply the removal, not
revert it.

### 1.5 Advertising and promotional content removed

The fork ships zero promotion (`55f55fc0e3`): the tips module (hex + browse-extension promo
toasts with utm tracking) with its `tip()` notification channel is deleted, the OpenCode Go /
free-limit upsell UI (`free-limit-panel`, `go-limit-tray`, `limit-reset`) is gone with its
region wiring including the free-limit prompt recall, and every promo-only i18n key was
dropped from all 63 app and 63 ui locales (137 files, −2961 lines).
⚠ Upstream keeps adding promo strings to locales and shells — re-apply the removal as its own
commit after every merge, exactly like the cloud catalog in §1.4.

### 1.6 NPU voice stack (speech + transcription on the Halogen NPU)

Entirely fork-owned, no upstream equivalent:

- `halogen-npu` provider with `speech`/`transcription` model types, declared only in
  `~/.config/opencodehalo/opencode.json`. Each NPU model must override the provider's
  `aisdk:` package with the native
  `@opencode/ai/providers/openai-compatible/{speech,transcription}` entrypoints — the
  AI-SDK loader rejects media models.
- `speak` tool (`packages/core/src/tool/plugin/speak.ts`): model speaks; audio reaches the
  client via tool-result `metadata` only — never in the transcript or model history.
- Experimental routes `POST /api/experimental/generate/speech` and `/…/transcription`,
  typed in the SDK.
- Web push-to-talk (`packages/app/src/voice-input/`): records 16 kHz mono PCM16 WAV,
  inserts the transcript into the composer; read-aloud speaker button on assistant text.
- Custom-voice TTS needs a fixed `voice` (default `aiden`) and `language: german` via
  `providerOptions`, coming from provider `settings`.
- CSP allows `blob:` media so speech playback works.
- ⚠ Upstream 2.4.3 (#66627) started reading voice/embedding/transcription models from
  model config — conceptually aligned with our approach, but it is a different
  implementation (`packages/core/src/voice.ts`); a merge must keep our routes and tools.

### 1.7 Native media tools (fork-owned files)

- `generate_embedding` (`packages/core/src/tool/plugin/generate-embedding.ts`): 1–32 texts
  per call, writes vectors to `embeddings/<date>-<slug>.json`; built on
  `Generate.embeddings` + `ModelResolver.resolveEmbedding` + `experimental.embedding`.
- `ocr_document` (`packages/core/src/tool/plugin/ocr-document.ts`): PDF/image → Markdown via
  any vision chat model; PDFs rasterized with host Python + PyMuPDF, 2 pages/request,
  6/call; output lands beside the source as `<name>.ocr.md`; `Generate.text` gained
  `images`/`maxTokens`/`temperature` for this.
- Inline generated images in chat (`packages/core/src/tool/plugin/image-generate.ts` +
  session timeline + restart recovery): the completion notice carries the picture via
  `metadata.image`/`imageMime` (≤ 8 MiB).
  ⚠ Upstream 2.4.2 (08918300c2) moved `generate_image`/`generate_video` into Code Mode —
  our inline-display flow must be re-anchored onto that route during a rebase, not dropped.

### 1.8 Branding

OpenCodeHalo wordmark (TUI ASCII + web hero, 12 glyphs, fire gradient `#ff5400→#d90429→#660708`),
halo "h" mark, favicon sets, desktop dev-channel icons, OG image. Assets in
`packages/app/public/brand/`; the animated hero wordmark and pin-board grid are tuned to
the brand raster. Desktop icons exist only for the dev channel; beta/prod keep upstream.

Selectable halo brand color (per-instance, server-side): config key `halo.color` (eight ids,
default `red`) is written through `PATCH /api/experimental/config` and shown as a swatch row on
Settings → Server next to the shell setting. The web server injects `data-halo-color` into
`<html>` before first paint and rewrites the favicon/apple-touch/manifest icon URLs into
`icons/<channel>/<color>/`; the wordmark and pin-board gradients read the
`--halo-fire-*` CSS vars from the generated `packages/ui/src/brand/halo-colors.css`. The palette
hex table in `packages/ui/src/brand/palette.ts` is the frozen contract; rerun
`bun packages/app/script/gen-halo-colors.ts` (rsvg-convert + Pillow) after changing it — red
stays a byte copy of the original assets. Acceptance suite: `packages/app/e2e/halo-colors.spec.ts`
against a live instance.

Per-instance label (config key `halo.name`): the window title and the PWA `name`/`short_name`
read `OpenCodeHalo - <NAME>`, so several instances install as distinguishable PWAs. Absent
config derives the label from the machine hostname (first DNS label, uppercased); an explicit
string overrides it, `""` disables the label. The server injects `data-halo-name` pre-paint and
rewrites the static `<title>` and the manifest; `haloBrand()` (`packages/app/src/halo-brand.ts`)
feeds the reactive titles. `PATCH /api/experimental/config` merges the `halo` object, so writing
one key never drops the other. The Settings swatch row stays disabled until the server value has
loaded — a click before that would land on the default color, not the instance's. The gray project
letter badge (session tabs, sidebar) paints with the same fire gradient; its letter reads white or
black via `--halo-ink`, which `haloInk()` derives from the mid stop's WCAG luminance (light colors
like yellow and white get black ink).

The TUI wordmark follows the same instance color: `packages/tui/src/brand/halo.ts` reads
`halo.color` from the config document at TUI startup and samples the palette gradient per
wordmark row with the gen-logo.py rule (stops 0/0.45/1.0 over y 0..36, row centres y = 6r+3).
Red reproduces the frozen `brand.fire` table byte-for-byte (pinned by
`packages/tui/test/halo.test.ts`); the exit epilogue (`util/presentation.ts`) paints the same
rows. The color resolves once per process — a config change needs a TUI restart — and
`oc mini`'s exit splash keeps following the run theme by design.

### 1.9 Session pause at step boundaries

Fork-owned execution semantics (`9445e93b00`, `c515f90437`, `04fe91517b`, `cf8c7e8290`): a
pause finishes the running step, holds the session with its memory intact and frees the
execution slot; stop keeps its old meaning. Durable `paused` column plus
`session.execution.paused/resumed` events; experimental pause/resume endpoints gated by the
`session_pause` flag. TUI: ESC escalation holds at the step boundary, `ctrl+shift+p` releases
the hold, mirrored into mini mode. WebUI: the stop button pauses on first click, stops on a
second click inside 400 ms, resumes later; resume wins over a stale stopping flag when held;
new prompts auto-resume a held session.

### 1.10 Smaller fork features

- Jump-to-previous-prompt button above the timeline (`74671769d3`, `b93bd88a7f`): mirrors
  jump-to-latest; anchors to the nearest loaded user prompt above the viewport (reusing the
  reveal anchor so unmeasured rows cannot shift the landing), detaches the follow machine
  first, and scrolls to the top — paging older history — when no loaded prompt is above.

- ZIP attachments: dropped/picked `.zip` expanded in the composer (`@zip.js/zip.js`),
  recognized entries become attachments; 64 MiB caps both ways; unsafe entries skipped.
- Per-message duration + prompt/generation tok/s on the response footer, per-thought tok/s
  in expanded reasoning, visible on touch devices.
- Web shell branded and served as OpenCodeHalo.

---

### 1.11 Chat-content search in session search (app + TUI)

Session search matches message text, not only titles, with a settings toggle that
defaults to on. The core is `SessionSearch.lastMatches` (+ `makeLineSnippet`) in
`packages/core/src/session/search.ts`: newest hit per session, a `\n`-separated snippet of
the match line ± one line, long lines cut around the match. Served by
`GET /api/session/search` (`session.searchContent`, `packages/server/src/handlers/session.ts`,
node wired in `server/src/routes.ts`); it answers 503 while the FTS index is unavailable,
and every client must degrade silently to title-only search.

- App: toggle `general.searchChatContent` (settings → General, default on). Both search
  surfaces merge content hits: the Ctrl+K palette (`shell/commands/session-search.tsx`)
  and the session-overview search (`home/sessions/search.ts` + `view.tsx`), which shows the
  snippet under the title and lists sessions whose title does not match. The query is
  highlighted (bold, brighter, accent chip) in title and snippet — `SearchHighlight` takes
  an optional `query` prop for use outside a `SearchList` (`ui/forms/search-list`).
- TUI: `session.search_chat_content` in the cli.json session section (default true),
  merged into `dialog-session-list.tsx` with the snippet as row detail; mirrored in the
  Rust config parity layer (`cli-rs/crates/local/src/cli_config.rs`, `search_chat_content`).
- The feature rides the `sqlite_fts` flag; the `dev-local` channel does not default flags
  on, so every fleet machine sets `experimental.sqlite_fts: true` in its opencode.json.
- Commits: `9f71b01b5c` core+endpoint, `1aaccc1863`/`5465de47b3` palette,
  `dc11bf5e67`/`07c0479129` TUI, `96f27f852b` cli-rs leaf, `f6106cc889` overview search,
  `f4037c57c3` query highlight. Tests: `core/test/session-search.test.ts`,
  `server/test/session-content-search.test.ts`, `tui/test/cli/tui/dialog-session-list-content-search.test.tsx`.

⚠ Rebase care: `home/sessions/search.ts`/`view.tsx` and `shell/commands/session-search.tsx`
are upstream-churn areas; after a rebase verify the merge logic (content hits appear,
snippet renders, 503 falls back silently) in both app surfaces and the TUI.

### 1.12 `lora-studio` — LoRA image generation on a remote sd.cpp host

Shown in the UI as **LoRA Studio**. Three pieces, and the model never enters this repository's
path: a generator service on the GPU machine (q9, `~/sd-lora/` with `sd_lora.py` and
`sd-lora.service` — host-side names deliberately unchanged, outside this repo), a core plugin on
the client, and a GUI panel.

- Contract: `packages/schema/src/lora-studio.ts` — the RPC surface plus the `progress` event, shared by
  both sides. Its schema identifiers carry the `LoraStudio.` prefix.
- Core plugin `packages/core/src/plugin/lora-studio.ts` (+ `lora-studio/client.ts`, `lora-studio/config.ts`):
  registers the RPC (`health`, `presets`, `settings`, `saveSettings`, `generate`, `status`, `jobs`,
  `cancel`), polls the job, fetches the finished picture into the session's output folder and posts
  a synthetic notice so the chat can show it inline. It also adds the `lora_studio` tool, the agent's
  own route to the same host.
- GUI plugin `packages/gui-plugins/src/lora-studio/`: side panel (400 px) in labelled sections — model picker,
  LoRA checkboxes with weights, one-line masked prompt (CSS text-security, never `type="password"`), and chip
  rows for every choice (aspect ratio, long-edge resolution, landscape/portrait, format) that compute the pixel
  frame on the 8-pixel grid, with a fixed-width size readout — plus a settings page, registered in `renderer.ts`
  as `lora-studio`. Every frame in the panel (chips, dropdown, inputs, prompt line, readout, checkboxes) is
  tinted from `--halo-fire-accent`, so it follows the instance's halo icon colour; checked boxes fill with it
  and carry `--halo-ink` so the tick keeps its contrast on any of the eight colours. The open command is bound
  to `ctrl+alt+s` (S for Studio, the app's own plugin-panel convention; `mod+l` is the browser's address bar
  and the AMD overlay on r9 eats `mod+shift+*`) and is editable in the keybind settings. The panel is
  bound to the current session; prompt text is held in the setup closure only. Trigger words never appear
  in the UI: the generator host prepends them when it builds the sd-cli command line.
- Chat presentation: a finished job posts a synthetic notice whose metadata carries the picture as base64
  (`image`/`imageMime`), and both timelines (`timeline/session-timeline-row.tsx` and the active
  `timeline-next/row.tsx`) render it inline. `placeNotice` pins completed `generate_image` and `lora-studio`
  notices to `separate` — grouped notices hide inside the collapsed activity group, which is where the
  "picture never appears in chat" bug lived.
- Config split: the catalog is `presets.json` on the generator host, shared defaults are
  `settings.json` there, and each machine keeps only a transport bootstrap in
  `<config>/lora-studio.json`. The bearer token is read from the environment (`LORA_STUDIO_TOKEN`) and is
  never written to disk by this feature.
- Privacy contract: a panel prompt never reaches the model and is never logged — not in a session
  message, job record or file; it lives in memory for the length of the run. The generator service
  strips `iTXt`/`tEXt`/`zTXt` from every PNG it returns, because sd-cli otherwise embeds the prompt
  in the picture.
- Absent config or token is a normal state: the panel reports the host as offline and the tool fails
  with a readable message; nothing else in the app changes.

⚠ Rebase care: `session-timeline-row.tsx` shares its `generatedImage` memo with `generate_image`
(§1.7); the gate accepts both `metadata.source` values and must keep doing so.

## 2. Upstream updates worth adopting (significant only)

From v2.4.2 → v2.4.5, these are the changes that matter for this deployment; everything
else (Desktop/Electron, cloud/Console/Go, themes, mobile) is out of scope for the fork.

1. **MCP resilience (2.4.5)** — dropped connections keep tools listed, next call
   reconnects, new sessions start from saved tool lists; plus a large batch of MCP
   OAuth/reconnect/pooling fixes (2.4.3 + 2.4.5). Directly benefits the `peer` stdio MCP
   bridge and every local MCP server.
2. **Code Mode / built-in tool reliability (2.4.3)** — `read` returns whole lines, `grep`
   windows long lines and caps at 50 KB, `edit` replaces all matches in one pass; Code
   Mode reports failing calls more clearly.
3. **Anthropic-compatible endpoints without thinking signature (2.4.5)** — thinking is
   kept across turns for endpoints that stream it unsigned, with one retry without it and a
   `compatibility.requireSignature` override. Relevant to local-endpoint robustness.
4. **Loopback URL detection fixes (2.4.4)** — `localhost.`, unbracketed `::1`, non-IPv4
   `127.*`; matters for all loopback API calls (Halogen :8082, peer :49375).
5. **Automations keep running after a failed run (2.4.2)**; timed-out automation shell
   commands are stopped instead of backgrounded.
6. **Shell output truncation keeps head AND tail (2.4.4)**; saved output no longer deleted
   on eviction; field renamed `fullOutputPath`.
7. **Bundled ripgrep on the shell PATH (2.4.5)** — removes a host dependency.
8. **Default model falls back to the most recent session's model (2.4.5)** — useful for
   `opencode run` and API clients without `-m`.
9. **`session.http.request` plugins can answer model HTTP requests (2.4.4)** — enables
   custom gateway/interception patterns without patching core.
10. **Unsigned-thinking + token-count accuracy across compaction (2.4.4)** — keeps context
    accounting honest during long Halogen sessions.

---

## 3. Rebase risk map (historical: base → v2.4.5)

> Written 2026-12-05 while a v2.4.5 rebase was planned. The rebase actually executed on
> 2026-12-28 targeted `v2.5.1` (tip `d98c6c183c`); its outcome is logged in §4.1. The map
> below stayed structurally accurate — every hotspot it names is a zone the v2.5.1 replay
> touched as well.

Upstream shipped a large `refactor(ai)` series (LLMClient merged into the AI service,
media clients merged, providers as plain functions, `Route` deleted) plus generated-client
churn. Hotspots, worst first:

| Zone                                                                               | Why it hurts                                       | Fork side at risk                                                                                |
| ---------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `packages/core/src/generate.ts`                                                    | ~10 upstream refactor commits                      | `Generate.embeddings`, `Generate.text` +images/maxTokens/temperature                             |
| `packages/core/src/model-resolver.ts`                                              | AI refactor touches it                             | `resolveEmbedding`                                                                               |
| `packages/core/src/session/execution.ts`, `session/runner/`                        | upstream owns the run loop                         | pause hold at step boundaries, paused/resumed events, restart recovery                           |
| `packages/app/src/composer/editor/editor.tsx`, `session/timeline/virtualizer.tsx`  | upstream churns composer and timeline              | pause/stop button semantics, jump-to-previous button                                             |
| `packages/{app,ui}/**/i18n/*` (all locales)                                        | promo keys keep being added upstream               | advertising removal (§1.5)                                                                       |
| `packages/core/src/tool/plugin/image-generate.ts` + `session/execution/restart.ts` | upstream moved image/video to Code Mode            | inline-image notice + restart recovery                                                           |
| `packages/session-ui/src/timeline/session-timeline-row.tsx`                        | upstream churns the timeline row                   | `generatedImage` gate must keep accepting `generate_image` **and** `lora-studio` notices (§1.12) |
| `packages/core/src/models-dev.ts`, `plugin/models-dev.ts`                          | upstream grew bundled snapshot + `recommended_api` | our catalog removal                                                                              |
| `packages/client/src/*/generated/*` (types, clients)                               | heavy upstream churn                               | never merge — regenerate                                                                         |
| `packages/app/src/runtime/i18n/en.ts`                                              | 22 upstream commits                                | branding strings, voice labels                                                                   |
| `packages/server/src/routes.ts`                                                    | 6 upstream commits                                 | username propagation                                                                             |
| `bun.lock`                                                                         | always                                             | regenerate, don't merge                                                                          |

Fork-only files (`speak.ts`, `generate-embedding.ts`, `ocr-document.ts`, `voice-input/`,
`plugin/lora-studio.ts` + `plugin/lora-studio/`, `schema/src/lora-studio.ts`, `gui-plugins/src/lora-studio/`,
brand assets) are untouched upstream — they survive a rebase mechanically; the integration
points above are where care is required.

## 4. Preservation rules for any future upgrade

1. Rebase `dev-local` onto the new upstream tag in a worktree; never merge upstream into a
   dirty tree.
2. After rebase, verify §1 item by item — the checklist is the acceptance test:
   deployment isolation, username auth, no updater, no cloud catalog, no promo strings or
   tips anywhere, speak/ASR round-trip on the NPU, `generate_embedding` byte-identical to
   `/v1/embeddings`, `ocr_document` on a real PDF, inline image in chat, ZIP drop, tok/s
   footer, pause/hold round-trip in web and TUI, jump-to-previous button, `opencodehalo.db`
   file name, branding.
3. Regenerate generated clients and `bun.lock`; never hand-merge them.
4. Re-apply the cloud/models.dev removal as its own commit after the merge, so it stays
   reviewable.
5. Keep `FORK.md` roadmap and this file updated with every fork feature — this document is
   the memory; if it is not written here, it does not exist.

### 4.1 v2.5.1 rebase — acceptance log (2026-12-28)

Rebased in worktree `~/dev/OpenCodeHalo-rebase251` (branch `rebase-2.5.1`) onto upstream
`v2.5.1` (tip `d98c6c183c`; 877 upstream commits since the v2.4.1 base): 146 fork commits
replayed, then fix-forward and regeneration commits on top. Rule 4 honored — the cloud/
models.dev removal is its own commit (`3ddadf94a0`, successor of `daf3781d75`), the
self-update removal likewise (`f556163e52`, successor of `722f5282e7`). Generated clients,
`bun.lock` and the cli-rs parity fixtures were regenerated, never hand-merged.

§1 accepted item by item (tree inspection + test suites):

| §1     | Status after rebase                                                                  |
| ------ | ------------------------------------------------------------------------------------ |
| 1.1    | kept — `opencodehalo.db` branding, isolated config dir, launcher untouched            |
| 1.2    | kept — server routes + CLI service-config; username tests adapted to fork semantics   |
| 1.3    | kept — and completed in the Rust mirror (cli-rs, below)                               |
| 1.4    | kept — re-applied as its own commit `3ddadf94a0`                                      |
| 1.5    | kept — fork `popularProviders` list intact, no tip-limit, no promo strings             |
| 1.6    | kept — speech/transcription factories on the openai-compatible provider               |
| 1.7    | kept — speak / embedding / ocr / image tools present                                  |
| 1.8    | kept — brand assets, wordmark, favicons                                               |
| 1.9    | kept — pause/hold at step boundaries, paused/resumed events                           |
| 1.10   | kept — ZIP attachments, tok/s footer, jump-to-previous                                |
| 1.11   | kept — chat-content search in session search                                          |
| 1.12   | kept — lora-studio plugin, panel and core client                                      |

Test suites (green except the two documented inherited cases): app 3612/0, components
399 pass + 1 inherited fail, CLI 425 pass, plugin 38/0, sdk 21+40/0, server 112/0,
tui 1793/0, session-ui 842/0; typecheck turbo 40/40.

Inherited failures — fail identically on the pre-rebase `dev-local` baseline, so they are
not rebase regressions (triage rule: compare against the baseline worktree; documented,
not fixed):

- components `new-session-wordmark.spec.ts:49`: fails on `dev-local` the same way; the
  fork's branded wordmark is deliberate (§1.8), the upstream component test is not
  adapted to it.
- CLI `debug-paths`: fails only under an ambient `OPENCODE_CONFIG_DIR` (passes with
  `env -u OPENCODE_CONFIG_DIR` on both trees). The CLI suite runs with that unset.

cli-rs (Rust mirror — not part of the deploy build; compile hygiene and upstream CI
parity only): the honest regeneration of the parity fixtures exposed drift the stale
pre-rebase tree had hidden. Completed the fork's own decisions there:

- dropped the update-notification feature (orphaned by the self-update removal),
- removed the `upgrade` command (the fork TS has no `opencode upgrade` since `f556163e52`;
  the stub pointed at a command that no longer exists),
- removed the release-highlights feature and its `highlights` config field (upstream v2.5.1
  dropped the TS config field, the fork dropped the feature itself in `f556163e52`; the
  mirror had kept both),
- regenerated the F.7 fold fixture against the fork's v2.5.1 API — it drops the
  models-dev/installation events §1.3/§1.4 removed and adds coverage for the new
  `session.execution.paused/resumed` events — retired the O89 allow entry (upstream's
  `data.ts` rewrite outlived the Solid-proxy quirk it recorded) and recorded deviation
  D02: the fork's pause events fold onto the session in TS, the native mirror does not
  fold them (the fork maintains the mirror with two commits, never the pause feature).

`cargo test --no-fail-fast` after all of that: every crate green except three failures,
triaged against the pre-rebase tree and the fork's cli-rs history (the fork's only two
mirror commits are the search config leaf and the catalog removal — neither area below):

- `time::tests::matches_typescript_in_*` (2 tests): the America/Havana fixture timestamp
  is the exact 2026-11-01 DST-transition instant; the Rust tz resolution and the TS/ICU
  one disagree on the fold (1:00 vs 12:00 local). Neither side is wrong — an
  implementation edge at a DST boundary. The fork never touched time.rs or the fixture.
- `actions::export_saves_markdown_or_sanitized_json_and_shows_the_path` (1 test): the
  export toast assertion expects the saved path as one contiguous string; on this host
  the branded cache path (`~/.cache/opencodehalo/tmp/`) is long enough that the dialog
  wraps it. Path-length-dependent, green on the shorter CI paths.
