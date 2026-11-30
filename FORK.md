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
- Voice: the NPU speech/ASR providers and the two experimental generation routes are OpenCodeHalo-only (`~/.config/opencodehalo/opencode.json`); upstream v2's config stays free of them. The model itself gets a `speak` tool while a speech model is available (`packages/core/src/tool/plugin/speak.ts`): it says text aloud and hands the audio to the client through the tool result's `metadata`, so the transcript and the model's own history never carry audio bytes. The web push-to-talk control lives in `packages/app/src/voice-input/` and inserts a transcription into the composer; read-aloud adds a speaker button to assistant text that plays the configured speech model. Both models override the provider's `aisdk:` package with the native `@opencode/ai/providers/openai-compatible/{speech,transcription}` entrypoints — the AI-SDK loader rejects media models. Halogen's custom-voice TTS needs a fixed `voice`; the default `aiden` comes from the provider `settings` in the Halo config and reaches the media models through their `providerOptions`, together with `language: german` — without it the model reads German text with English phonemes. Accepted languages are `auto, beijing_dialect, chinese, english, french, german, italian, japanese, korean, portuguese, russian, sichuan_dialect, spanish`; accepted voices are `aiden, dylan, eric, ono_anna, ryan, serena, sohee, uncle_fu, vivian`. Upstream cloud realtime voice is unused.
- Tailnet access: Halo is reachable from the tailnet at `https://<host>.<tailnet-domain>:8443` (`tailscale serve --https=8443 http://127.0.0.1:49375`, off with `tailscale serve --https=8443 off`). It gets its own port instead of a path prefix because the web app uses absolute asset paths, which a stripped prefix would break. The certificate is a real Let's Encrypt one for `*.ts.net`, so iOS trusts it; the microphone needs that HTTPS origin.
- Basic-auth user: the Halo service runs as user `marcoherglotz`, so the web connect form has a username field (`server.connect.username`); an empty one keeps the upstream default `opencode`. The name travels with the stored server (`ServerHttpBase.username`) and must be forwarded by every place that rebuilds an endpoint — health probe, HTTP client, sync endpoint machine — or `/api/info` answers 401 while the saved credential looks correct.
- Commits: conventional style `type(scope): summary`; branch names of at most three words, no `feat/` prefixes.

## Roadmap

- [x] Phase 1a — configurable service username (`server/auth.ts`, `server/options.ts`, `server/process.ts`, `server/routes.ts`, `cli/services/service-config.ts`, `cli/server-process.ts`, tests)
- [x] Phase 1b — remove the self-update feature (cli, schema, server, tui, gui-plugins, app; commit `722f5282e7`)
- [x] Phase 1c — remove cloud models/providers (core plugin registrations, models.dev catalog, tui/app connect UI; commit `daf3781d75`; speech/transcription factories on the openai-compatible provider landed in `826020934f`)
- [x] Phase 1d — branding: TUI ASCII wordmark → OpenCodeHalo (brand SVGs and favicons still pending)
- [x] Phase 1e — installed **only as OpenCodeHalo**: `opencodehalo` launcher → isolated `~/.config/opencodehalo`, user unit on `127.0.0.1:49375`; upstream v2 untouched on `/usr/bin/opencode` / 49374. Username-aware service discovery fixed in `26840f458d`; both instances verified live.
- [ ] Phase 2 — model overview + AutoLoader when no model is loaded/active
- [ ] Phase 2 — voice: halogen NPU speech (`qwen3-tts-1.7b-customvoice` via `/v1/audio/speech`) and ASR (`qwen3-asr-1.7b` via `/v1/audio/transcriptions`). Done: the `halogen-npu` provider (types `speech`/`transcription`) is configured **only** in `~/.config/opencodehalo/opencode.json` and lists through `GET /api/model?types=…`; the single-container NPU stack is active as `~/halogen-flash/docker-compose.yml` (original two-container file saved as `docker-compose.2container.yml`, devices `/dev/accel/accel0` + `/sys:/host/sys`, rw models volume, `HALOGEN_NPU_MODELS=qwen3-asr-1.7b,qwen3-tts-1.7b-customvoice`); experimental routes `POST /api/experimental/generate/speech` and `/…/transcription` are implemented and typed in the SDK (`432914a167`); the web push-to-talk control records at 16 kHz mono PCM16 WAV and inserts the transcript into the composer (`3e1461bc68`); assistant answers can be played back through the NPU speech model via a speaker button in the response footer, injected through the session UI `DataProvider`. The Halo config must override each NPU model's package with the native speech/transcription entrypoint; an `aisdk:` package only produces chat models and is rejected for media. Live tests on a separate port reached both routes and failed only because the Halogen API was still loading. Verified end-to-end on the NPU stack: `/v1/audio/speech` produced an MP3 for "Hallo, das ist ein Test der NPU Sprachausgabe.", ffmpeg converted it to 16 kHz mono WAV and `/v1/audio/transcriptions` returned that exact sentence. Open: reinstall the final rebuilt binary, re-run the round-trip against port 49375, and add TUI read-aloud. The `essentials-watch` watchdog stays paused until the download finishes because it treated the loading server as unhealthy and restarted it every minute.
- [ ] Phase 2 — ZIP read support in the file dialog and via drag-and-drop
- [ ] Phase 2 — per-message duration + prompt/generation tokens-per-second + end-of-session analytics summary. Done: turn duration and turn tok/s on the response footer (`99f2bea6df`) plus per-thought tok/s in the expanded reasoning body and on touch devices (`2e9962421a`: `SessionTurn.reasoningTokensPerSecond` attributes the message's reasoning tokens to its reasoning parts; the footer speed slot is no longer hover-gated, so iPhone shows it). Open: end-of-session analytics summary.
- [x] Phase 2 — inline images in the chat: the `generate_image` completion notice carries the saved picture (base64, ≤ 8 MiB, `metadata.image`/`imageMime`) and the web timeline renders it under the notice line; restart recovery attaches the same (`43fa6c92a4`). Verified end-to-end on a test port: a prompted session produced a notice with `state=completed` and a 294 KB PNG in the metadata.
