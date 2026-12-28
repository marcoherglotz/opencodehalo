# Configurable service username

The web service protects itself with HTTP basic auth. Upstream hardcodes the username
`opencode`; the fork makes it configurable, so an instance can carry its own identity
instead of a brand name.

## How it works

- The web connect form has a username field (`server.connect.username`); an empty value
  keeps the upstream default `opencode` for compatibility.
- The username travels with the stored server as `ServerHttpBase.username` — it is part of
  the server identity, not a per-request decoration.
- **Every place that rebuilds an endpoint must forward it** — the health probe, the HTTP
  client, the sync endpoint machine. Miss one and `/api/info` answers 401 even though the
  stored credential looks correct. That propagation is the whole maintenance surface of
  this feature.

## Files

- `packages/core/src/server/auth.ts` — basic-auth middleware
- `packages/core/src/server/options.ts`, `server/process.ts`, `server/routes.ts`
- `packages/cli/src/services/service-config.ts`, `cli/src/server-process.ts`
- the app connect form (`packages/app`)

## See also

[configuration.md](../configuration.md) — the key in context.