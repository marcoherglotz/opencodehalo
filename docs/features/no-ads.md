# No ads, no promotion

The fork ships **zero promotion**. No tips module, no upsell UI, no tracking toasts — and
the removal is kept complete down to the locale files.

## What was removed

- the **tips module**: promotional toasts (including browser-extension promos) with UTM
  tracking, and the `tip()` notification channel that carried them,
- the **OpenCode Go / free-limit upsell UI**: `free-limit-panel`, `go-limit-tray`,
  `limit-reset`, their region wiring and the free-limit prompt recall,
- every **promo-only i18n key**, dropped from all 63 app and 63 ui locales — 137 files,
  −2961 lines.

## Why it matters

Promo strings are not just noise: they are a channel. A tips module with UTM tracking is
telemetry by another name, and upsell panels turn the tool into a funnel. The fork's rule:
if a UI element exists to move users toward a commercial surface, it does not ship.

## Rebase note

Upstream keeps adding promo strings to locales and shells. After every merge, the removal
is re-applied as its own commit — exactly like the cloud catalog removal (see
[updating.md](../updating.md)). The check is mechanical: no promo keys in any locale, no
`tip()` channel, no limit panels.