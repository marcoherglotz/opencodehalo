# OpenCodeHalo documentation

Everything the fork adds or changes, documented. Start with the
[README](../README.md) for the overview; these pages carry the detail.

## Contents

| Page | What it covers |
| --- | --- |
| [getting-started.md](getting-started.md) | Build, install, run — dev mode and a permanent local install |
| [configuration.md](configuration.md) | Config roots, `opencode.json`, halo branding keys, LoRA Studio bootstrap |
| [updating.md](updating.md) | How the fork tracks upstream releases (the rebase procedure) |
| [features/](features/) | One page per fork feature — the full inventory |

## Feature inventory

The fork-owned features (the reason the fork exists — see the
[preservation contract](../README-HALO.md) §1 for the engineering view):

1. [Isolated deployment](features/isolated-deployment.md) — never replaces an existing OpenCode
2. [Configurable service username](features/configurable-auth.md) — the basic-auth user is yours
3. [Self-update removed](features/no-self-update.md) — the binary never phones home
4. [Cloud providers and catalog removed](features/no-cloud.md) — local endpoints only
5. [Advertising removed](features/no-ads.md) — zero promotion, zero upsell UI
6. [Voice stack](features/voice.md) — speech, transcription, push-to-talk, read-aloud
7. [Native media tools](features/media-tools.md) — OCR, embeddings, inline images
8. [Branding](features/branding.md) — wordmark, eight halo colors, per-instance label
9. [Session pause](features/session-pause.md) — pause at step boundaries, stop stays stop
10. [Smaller features](features/smaller-features.md) — jump-to-prompt, ZIP attachments, tok/s footers
11. [Chat-content search](features/content-search.md) — search message text, not only titles
12. [LoRA Studio](features/lora-studio.md) — LoRA image generation on a remote sd.cpp host

## Conventions

- Code, config and identifiers stay English; the fork is TypeScript throughout (Bun).
- The TUI and the web app are the two supported surfaces. Desktop/Electron builds are not
  part of the fork's deployment scope.
- Every feature above has a home in the source tree that a rebase must not lose; the
  [acceptance checklist](../README-HALO.md) maps each one to its files.