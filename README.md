<p align="center">
  <picture>
    <source srcset="packages/app/public/brand/opencode-halo-wordmark-white.svg" media="(prefers-color-scheme: dark)">
    <img src="packages/app/public/brand/opencode-halo-wordmark-grey.svg" alt="OpenCodeHalo" width="472">
  </picture>
</p>

<h3 align="center">The self-hosted, ad-free AI coding agent.</h3>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-660708?style=flat-square"></a>
  <img alt="Upstream base: v2.5.1" src="https://img.shields.io/badge/upstream-v2.5.1-ff5400?style=flat-square">
  <img alt="Local-first" src="https://img.shields.io/badge/local--first-no%20cloud-660708?style=flat-square">
  <img alt="No ads" src="https://img.shields.io/badge/ads-none-d90429?style=flat-square">
</p>

<p align="center">
  <a href="#what-this-fork-is">What is this?</a> ·
  <a href="#features">Features</a> ·
  <a href="#what-was-removed">What was removed?</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/">Documentation</a>
</p>

---

## What is this?

**OpenCodeHalo** is a fork of [OpenCode](https://github.com/anomalyco/opencode) — the open
source AI coding agent — rebuilt around one idea: **your machine, your models, your data.**

It keeps everything that makes OpenCode excellent (the TUI, the web app, agents, tools, MCP,
sessions) and strips everything that pulls your work toward someone else's cloud: no cloud
providers, no model catalog from a third party, no promotional content, no self-update
channel, no telemetry-shaped defaults. What remains runs entirely against **local or
self-hosted OpenAI-compatible endpoints** — and adds a set of capabilities upstream does not
have: on-device voice, native media tools, a LoRA image studio, session pause semantics, and
a brand system of its own.

The fork tracks upstream closely: it is regularly rebased onto current upstream releases
(currently **v2.5.1**), and every fork-owned feature is covered by a written
[preservation contract](README-HALO.md) so no upgrade ever drops it silently.

## Features

### 🏠 Local-first, by construction

- **No cloud providers.** Only local or self-hosted OpenAI-compatible endpoints are
  configurable. The models.dev catalog and every cloud provider plugin are gone.
- **No self-update.** The binary never phones home, never checks for updates, never prompts.
  You install a version; you keep that version until you decide to change it.
- **Isolated deployment.** OpenCodeHalo never replaces an existing OpenCode install: its own
  launcher, config (`~/.config/opencodehalo`), data, state and cache roots, its own service
  user and port, its own branded SQLite database. Both can live side by side.
- **Configurable auth.** The web service basic-auth username is configurable (upstream
  hardcodes `opencode`), so an instance can carry its own identity.

### 🎨 A brand system, not a theme

- **OpenCodeHalo wordmark** (12 glyphs, fire gradient `#ff5400 → #d90429 → #660708`) in the
  TUI and the web hero, plus a halo "h" mark, favicon sets and an OG image.
- **Eight selectable halo colors** — blue, cyan, green, magenta, red (the default), violet,
  white, yellow. Per instance, server-side, applied before first paint (no flash), from the
  wordmark gradients down to the project letter badge.
- **Per-instance label.** Window title and PWA name read `OpenCodeHalo - <NAME>`, so several
  instances install as distinguishable PWAs on one device.

### 🎙️ Voice and media, native

- **Speech stack.** A `speak` tool lets the model talk; audio reaches the client as tool
  metadata only — never in the transcript, never in model history. Web push-to-talk records
  and inserts the transcript into the composer; assistant text gets a read-aloud button.
  Designed for on-device NPU inference, works with any OpenAI-compatible speech endpoint.
- **OCR tool.** PDFs and images become Markdown through any vision model (`ocr_document`).
- **Embeddings tool.** Batch text → vectors written to disk (`generate_embedding`).
- **Inline generated images.** Finished images appear directly in the chat timeline, not as
  a file path to go fetch.

### 🖼️ LoRA Studio

A side-panel image studio for remote [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp)
hosts: model picker, LoRA checkboxes with weights, frame chips that compute the pixel size on
an 8-px grid, and a prompt line masked by CSS (never a password field). The model never
enters the repository, the bearer token never touches disk, and a panel prompt never reaches
the model or any log — it lives in memory for the length of the run. The finished picture
lands in the chat inline.

### ⏸️ Session control that respects the work

- **Pause at step boundaries.** Pause finishes the running step, holds the session with its
  memory intact and frees the execution slot — stop keeps its old meaning. TUI: ESC holds at
  the step boundary; WebUI: the stop button pauses on first click, stops on the second.
- **Chat-content search.** Session search matches message text, not only titles — with
  snippets and query highlighting in both the app and the TUI.
- **Jump-to-previous-prompt**, ZIP attachments expanded in the composer, per-message
  duration and prompt/generation tokens-per-second in the response footer.

## What was removed?

The fork's removals are as deliberate as its additions. Each one is re-applied after every
rebase, because upstream keeps growing in these directions:

| Removed | Why |
| --- | --- |
| Cloud providers + models.dev catalog | Local endpoints only; no third party decides which models exist |
| Tips/promo module, upsell UI, promo i18n keys (137 files, −2961 lines) | Zero promotion, zero tracking toasts |
| Self-update (`opencode upgrade`, update checks, electron-updater) | The binary never phones home |
| Free-limit panels and recall prompts | No metering, no nudges |

## Quick start

Prerequisites: [Bun](https://bun.sh) ≥ 1.1, a POSIX system or Windows (WSL not required),
and at least one local OpenAI-compatible model server (e.g.
[llama.cpp](https://github.com/ggml-org/llama.cpp) `llama-server`, or any `/v1`-compatible
endpoint).

```sh
git clone https://github.com/marcoherglotz/opencodehalo   # your fork's URL
cd opencodehalo
bun install
bun dev        # the agent (TUI), dev mode
bun dev:web    # the web app, dev mode — in a second terminal
```

For a permanent install (built binary, systemd user unit, web service on its own port, the
isolated config roots) see [docs/getting-started.md](docs/getting-started.md). Point the
client at your model endpoint in `~/.config/opencodehalo/opencode.json` — the full layout is
documented in [docs/configuration.md](docs/configuration.md).

## Documentation

Everything is documented in [docs/](docs/) — every feature above has its own page, including
the configuration keys, the build pipeline, and the rebase procedure that keeps the fork
aligned with upstream:

- [docs/getting-started.md](docs/getting-started.md) — build, install, run
- [docs/configuration.md](docs/configuration.md) — `opencode.json`, roots, halo branding keys
- [docs/features/](docs/features/) — one page per fork feature
- [docs/updating.md](docs/updating.md) — how the fork tracks upstream releases
- [README-HALO.md](README-HALO.md) — the preservation contract (what must survive every rebase)
- [FORK.md](FORK.md) — the fork manifest and acceptance log

## Upstream and license

OpenCodeHalo is a fork of [OpenCode](https://github.com/anomalyco/opencode) by Anomaly,
copyright (c) 2025 opencode, licensed under the [MIT License](LICENSE). All fork-owned
additions carry the same license. Upstream trademarks and the OpenCode name belong to
their respective owners; this fork is an independent derivative and is not affiliated with
Anomaly.

---

<p align="center">
  <sub>Built on the shoulders of <a href="https://github.com/anomalyco/opencode">OpenCode</a> —<br>
  rebased, de-clouded, and given a halo.</sub>
</p>