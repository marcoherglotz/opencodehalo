# Configuration

## Config roots

OpenCodeHalo pins its own roots so it never touches an upstream OpenCode install:

| Root | Path | Holds |
| --- | --- | --- |
| Config | `~/.config/opencodehalo` | `opencode.json`, `lora-studio.json`, service files |
| Data | `~/.local/share/opencodehalo` | SQLite database (`opencodehalo.db`), sessions |
| State | `~/.local/state/opencodehalo` | runtime state, logs |
| Cache/tmp | `~/.cache/opencodehalo` | caches, temporary files |

The database file is branded like the roots. Deployments that run several build channels
against one database set `OPENCODE_DISABLE_CHANNEL_DB=1` in the launcher so every channel
opens the same `opencodehalo.db`.

## Models: local endpoints only

The fork carries **no cloud provider catalog**. You add providers the way the upstream
docs describe custom providers — an OpenAI-compatible endpoint is a `providers` entry with
the `@opencode/ai/providers/openai-compatible` package:

```jsonc
// ~/.config/opencodehalo/opencode.json
{
  "$schema": "https://opencode.ai/config.json",
  "providers": {
    "local": {
      "name": "Local server",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {
        "baseURL": "http://127.0.0.1:8080/v1"
      },
      "models": {
        "my-model": { "name": "My Model" }
      }
    }
  }
}
```

A local server that needs no credential simply omits `env`. Anything that speaks the
OpenAI chat API works: llama.cpp `llama-server`, vLLM, Ollama's OpenAI-compatible layer,
or a self-hosted gateway. Models with vision, speech or embedding capabilities are declared
per model type where the feature needs them (see
[features/voice.md](features/voice.md) and
[features/media-tools.md](features/media-tools.md)).

## Halo branding keys

Both keys are per-instance, server-side, and written through
`PATCH /api/experimental/config` (the Settings → Server page edits them):

| Key | Values | Effect |
| --- | --- | --- |
| `halo.color` | `red` (default), `blue`, `cyan`, `green`, `magenta`, `violet`, `white`, `yellow` | Recolors the wordmark gradients, icons and accent UI. Injected before first paint — no flash. |
| `halo.name` | any string | Window title and PWA name read `OpenCodeHalo - <NAME>`, so several instances install as distinguishable PWAs. Absent: derived from the machine hostname (first DNS label, uppercased). `""`: disables the label. |

Writing one key never drops the other (the config merge is per-object).

## Service auth

| Key | Effect |
| --- | --- |
| `server.connect.username` | The basic-auth username of the web service. Upstream hardcodes `opencode`; the fork makes it configurable. An empty value keeps the upstream default. The username travels with the stored server and must be forwarded by every endpoint rebuild (health probe, HTTP client, sync) or `/api/info` answers 401. |

The service password lives in the service credentials file under the config root and is
never part of this repository or its docs.

## Search

| Key | Surface | Effect |
| --- | --- | --- |
| `experimental.sqlite_fts` | server | Builds the FTS index that chat-content search runs on. The dev channel does not default flags on — set `true` explicitly. |
| `general.searchChatContent` | app | Toggle in Settings → General (default on): session search matches message text, not only titles. |
| `session.search_chat_content` | TUI | Same toggle for the TUI session list (cli.json session section, default true). |

Both search surfaces degrade silently to title-only search when the index is unavailable
(the endpoint answers 503).

## LoRA Studio bootstrap

`~/.config/opencodehalo/lora-studio.json` tells this client how to reach the generator
host. The catalog and shared defaults live on the generator host; the bearer token lives
only in the environment (`LORA_STUDIO_TOKEN`) and is never written to disk by the feature.

```jsonc
{
  "version": 1,
  "host": {
    "transport": "http",
    "baseURL": "http://127.0.0.1:8790",
    "fallbackURL": null,
    "sshHost": null,
    "tokenEnv": "LORA_STUDIO_TOKEN"
  },
  "output": {
    "dir": "generated-images",
    "keepOnServer": false
  },
  "overrides": {}
}
```

An absent config or token is a normal state: the panel reports the host as offline and the
tool fails with a readable message; nothing else in the app changes. Full detail in
[features/lora-studio.md](features/lora-studio.md).