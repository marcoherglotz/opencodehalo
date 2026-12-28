# Isolated deployment

OpenCodeHalo never replaces an existing OpenCode install. Both can live side by side on
one machine without sharing a single file, port or database.

## What is isolated

| Piece | OpenCodeHalo | Upstream OpenCode |
| --- | --- | --- |
| Launcher | `~/.local/bin/opencodehalo` | `/usr/bin/opencode` |
| Binary | `~/.local/lib/opencodehalo/opencode` | package-managed |
| Config | `~/.config/opencodehalo` | `~/.config/opencode` |
| Data | `~/.local/share/opencodehalo` | `~/.local/share/opencode` |
| State | `~/.local/state/opencodehalo` | `~/.local/state/opencode` |
| Cache/tmp | `~/.cache/opencodehalo` | `~/.cache/opencode` |
| Web service port | `49375` | `49374` |
| Database | `opencodehalo.db` | `opencode.db` |

The launcher execs the binary with all four roots pinned, so a single installation can
serve several build channels without them stepping on each other's data.

## Database branding

`database-path.ts` names the SQLite file after the fork (`opencodehalo`, plus the build
channel as a suffix). Deployments that want one database across all build channels set
`OPENCODE_DISABLE_CHANNEL_DB=1` in the launcher; every channel then opens the same
`opencodehalo.db`.

## Service unit

The web service runs as a systemd **user** unit (`Type=simple` — `serve --service` blocks,
and a `oneshot` unit would be killed at `TimeoutStartSec`):

```ini
ExecStart=%h/.local/bin/opencodehalo serve --hostname 127.0.0.1 --port 49375 --service
```

Exposing it beyond the loopback is your choice (a reverse proxy, Tailscale Serve, …); the
web app uses absolute asset paths, so it wants its own port rather than a path prefix
behind a stripping proxy. If you expose it over HTTPS with a real certificate, note that
the microphone (push-to-talk) requires a secure origin.

## Files

- `packages/core/src/database-path.ts` — the branded database name
- launcher + unit: deployment-owned, outside the repository