# Getting started

## Prerequisites

- [Bun](https://bun.sh) ≥ 1.1 (the fork is TypeScript/Bun throughout)
- A local or self-hosted OpenAI-compatible model server — e.g.
  [llama.cpp](https://github.com/ggml-org/llama.cpp) `llama-server` (`--port 8080` serves
  `/v1`), or any endpoint that speaks the OpenAI chat API
- Linux, macOS or Windows (the fork ships `linux-x64`, `linux-arm64`, `darwin-*` and
  `windows-x64` build targets)

## Development mode

```sh
git clone https://github.com/marcoherglotz/opencodehalo
cd opencodehalo
bun install

bun dev        # the agent (TUI)
bun dev:web    # the web app (Vite dev server) — second terminal
```

`bun dev` runs the CLI from source; the web app in `bun dev:web` connects to a running
serve instance. Type `check` for the lint+typecheck gate the repo uses.

## Building a binary

The build entry point lives in `packages/cli/script/build.ts`:

```sh
cd packages/cli
OPENCODE_TARGET=linux-x64 bun run script/build.ts --outdir=../../dist-linux
```

- `OPENCODE_TARGET` picks the platform (`linux-x64`, `linux-arm64`, `darwin-arm64`,
  `windows-x64`, …); the binary lands in `<outdir>/<target>/bin/opencode`.
- The web UI is embedded in the binary by default. **Never pass `--skip-web-ui`** for a
  build you intend to serve: the serve process then has no app archive and answers the web
  UI with 404s while the RPC keeps working — a silently broken install.
- Version stamping: by default the build stamps `0.0.0-<branch>-<UTC timestamp>`. For a
  clean, named release set `OPENCODE_VERSION` (e.g. `2.5.1-halo.1`); a version that does
  not start with `0.0.0-` builds as the `latest` channel. `OPENCODE_CHANNEL` overrides the
  channel explicitly.

## A permanent local install

OpenCodeHalo is built to sit **next to** an existing OpenCode install, never replace it.
The layout a deployment uses:

| Piece | Path |
| --- | --- |
| Binary | `~/.local/lib/opencodehalo/opencode` |
| Launcher (execs the binary with the roots pinned) | `~/.local/bin/opencodehalo` |
| Config root | `~/.config/opencodehalo` |
| Data root | `~/.local/share/opencodehalo` |
| State root | `~/.local/state/opencodehalo` |
| Cache/tmp root | `~/.cache/opencodehalo` |
| Database | `opencodehalo.db` in the data root |

Upstream OpenCode keeps `/usr/bin/opencode`, `~/.config/opencode` and port `49374`;
OpenCodeHalo uses its own roots and port `49375` — both run side by side.

A minimal systemd **user** unit for the web service:

```ini
# ~/.config/systemd/user/opencodehalo-serve.service
[Unit]
Description=OpenCodeHalo serve

[Service]
Type=simple
ExecStart=%h/.local/bin/opencodehalo serve --hostname 127.0.0.1 --port 49375 --service

[Install]
WantedBy=default.target
```

`Type=simple` matters: `serve --service` blocks, and a `oneshot` unit would be killed at
`TimeoutStartSec`. Enable with `systemctl --user enable --now opencodehalo-serve.service`,
then open `http://127.0.0.1:49375` — the web connect form asks for the basic-auth username
(your choice, see [features/configurable-auth.md](features/configurable-auth.md)) and the
service password.

## Where things go

- Sessions, messages and the FTS index live in the SQLite database in the data root.
- Generated images and tool outputs land in the session's output folder (configurable per
  client — see [configuration.md](configuration.md)).
- Logs: `journalctl --user -u opencodehalo-serve.service` for the service; the TUI writes
  to the state root.