# OpenCodeHalo

Custom fork of OpenCode v2 for the local-only LLM stack on host `l9`.

## Identity

- Name: **OpenCodeHalo** (OpenCode + Halo — named after the Halogen runtime this machine serves).
- Upstream base: `anomalyco/opencode` v2, `dev` @ `e1b5c45b96` (declares v2.4.1; upstream release 2.4.2).
- Local branch: `dev-local` — all fork work lives here; `dev` tracks upstream.
- Fork version string: `OPENCODE_VERSION = 2.4.1-halo` (mirrors the v1 `-m4c574r` suffix practice).
- Repo location: `~/dev/OpenCodeHalo`.

## Target frontends

- TUI + web app only. Desktop/Electron (`packages/desktop`) is out of scope.

## Standing decisions

- Stack: the fork stays TypeScript; Clojure (per the global profile) applies only to new standalone tools, never to rewriting this app.
- Self-update/upgrade: removed entirely — no `opencode upgrade`, no update checks, prompts or dialogs.
- Providers: local OpenAI-compatible endpoints only (`halogen`, `llama-cpp` from `~/.config/opencode/opencode.json`); the models.dev cloud catalog, cloud provider plugins and Console/Go features are removed.
- Auth: the service username is configurable (upstream hardcodes `opencode`; the default is kept for compatibility). Fork credentials: user `marcoherglotz`, password `[redacted]` — for the isolated OpenCodeHalo instance only.
- Deployment rule (29.11.2026): OpenCodeHalo never replaces the system `opencode`. Upstream v2 keeps `/usr/bin/opencode`, `~/.config/opencode/service.json` and port 49374 with its original credentials.
- Deployment layout: launcher `~/.local/bin/opencodehalo` (no hyphen, preserve spelling) execs `~/.local/lib/opencodehalo/opencode`; config directory is exactly `~/.config/opencodehalo`; state/data/cache live under `~/.local/state/opencodehalo`, `~/.local/share/opencodehalo` and `~/.cache/opencodehalo`; the user unit `opencodehalo-serve.service` binds `127.0.0.1:49375`.
- Service units: both `opencode-serve.service` and `opencodehalo-serve.service` use `Type=simple`. `serve --service` blocks in the foreground until shutdown; with `Type=oneshot` systemd never finished the start job and killed the server at `TimeoutStartSec`.
- Voice: the NPU speech/ASR providers are configured in the OpenCodeHalo config only (`~/.config/opencodehalo/opencode.json`); upstream v2's config stays free of them.
- Commits: conventional style `type(scope): summary`; branch names of at most three words, no `feat/` prefixes.

## Roadmap

- [x] Phase 1a — configurable service username (`server/auth.ts`, `server/options.ts`, `server/process.ts`, `server/routes.ts`, `cli/services/service-config.ts`, `cli/server-process.ts`, tests)
- [x] Phase 1b — remove the self-update feature (cli, schema, server, tui, gui-plugins, app; commit `722f5282e7`)
- [x] Phase 1c — remove cloud models/providers (core plugin registrations, models.dev catalog, tui/app connect UI; commit `daf3781d75`; speech/transcription factories on the openai-compatible provider landed in `826020934f`)
- [x] Phase 1d — branding: TUI ASCII wordmark → OpenCodeHalo (brand SVGs and favicons still pending)
- [x] Phase 1e — installed **only as OpenCodeHalo**: `opencodehalo` launcher → isolated `~/.config/opencodehalo`, user unit on `127.0.0.1:49375`; upstream v2 untouched on `/usr/bin/opencode` / 49374. Username-aware service discovery fixed in `26840f458d`; both instances verified live.
- [ ] Phase 2 — model overview + AutoLoader when no model is loaded/active
- [ ] Phase 2 — voice: halogen NPU speech (`qwen3-tts-1.7b-customvoice` via `/v1/audio/speech`) and ASR (`qwen3-asr-1.7b` via `/v1/audio/transcriptions`) — speech/transcription model factories on the `openai-compatible` provider, server endpoints, TUI/web read-aloud + voice input. Done so far: the `halogen-npu` provider (types `speech`/`transcription`) is configured **only** in `~/.config/opencodehalo/opencode.json` and lists through `GET /api/model?types=…`; the host NPU stack lives in `~/halogen-flash/docker-compose.npu.yml` (single container, `/dev/accel/accel0`, `/sys:/host/sys` for the fabric clock, rw models volume, `HALOGEN_NPU_MODELS=qwen3-asr-1.7b,qwen3-tts-1.7b-customvoice`). Open: switch the running stack over, then server endpoints + frontend.
- [ ] Phase 2 — ZIP read support in the file dialog and via drag-and-drop
- [ ] Phase 2 — per-message duration + prompt/generation tokens-per-second + end-of-session analytics summary
