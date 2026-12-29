# Branding

The fork has its own identity — wordmark, mark, color system, per-instance label — wired
through the app, the TUI and the served web shell.

## The wordmark

The **OpenCodeHalo wordmark** (12 glyphs, fire gradient `#ff5400 → #d90429 → #660708`)
appears in the TUI (ASCII) and the web hero (animated), with a halo "h" mark, favicon sets,
desktop dev-channel icons and an OG image. Assets live in `packages/app/public/brand/`.

## Eight halo colors

`halo.color` (per instance, server-side; default `red`): `red`, `blue`, `cyan`, `green`,
`magenta`, `violet`, `white`, `yellow`.

- Written through `PATCH /api/experimental/config`; the Settings → Server page shows a
  swatch row next to the shell setting.
- The web server injects `data-halo-color` into `<html>` **before first paint** (no flash)
  and rewrites the favicon/apple-touch/manifest icon URLs into `icons/<channel>/<color>/`.
- The wordmark and pin-board gradients read the `--halo-fire-*` CSS variables generated
  into `packages/ui/src/brand/halo-colors.css`.
- The palette hex table in `packages/ui/src/brand/palette.ts` is the frozen contract; after
  changing it, rerun `bun packages/app/script/gen-halo-colors.ts` (rsvg-convert + Pillow).
  Red stays a byte copy of the original assets.
- The TUI wordmark follows the color too: `packages/tui/src/brand/halo.ts` reads `halo.color`
  from the config document at startup and samples the palette gradient per wordmark row with
  the gen-logo.py rule. Red reproduces the TUI's `brand.fire` table byte-for-byte (pinned by
  `packages/tui/test/halo.test.ts`). The color resolves once per process — a config change
  needs a TUI restart; the exit epilogue paints the same rows. `oc mini`'s exit splash keeps
  following the run theme by design.
- Acceptance suite: `packages/app/e2e/halo-colors.spec.ts` against a live instance.

## Per-instance label

`halo.name`: the window title and the PWA `name`/`short_name` read
`OpenCodeHalo - <NAME>`, so several instances install as distinguishable PWAs on one
device.

- Absent config: derived from the machine hostname (first DNS label, uppercased).
- An explicit string overrides it; `""` disables the label.
- The server injects `data-halo-name` pre-paint and rewrites the static `<title>` and the
  manifest; `haloBrand()` (`packages/app/src/halo-brand.ts`) feeds the reactive titles.
- `PATCH /api/experimental/config` merges the `halo` object, so writing one key never drops
  the other.
- The Settings swatch row stays disabled until the server value has loaded — a click before
  that would land on the default color, not the instance's.

## Ink contrast

The gray project letter badge (session tabs, sidebar) paints with the same fire gradient;
its letter reads white or black via `--halo-ink`, which `haloInk()` derives from the mid
stop's WCAG luminance — light colors like yellow and white get black ink.

## Files

- `packages/app/public/brand/` — wordmark, mark, icons, OG image
- `packages/ui/src/brand/palette.ts`, `packages/ui/src/brand/halo-colors.css`
- `packages/tui/src/brand/halo.ts`, `packages/tui/test/halo.test.ts` — TUI wordmark color
- `packages/app/script/gen-halo-colors.ts` — the generator
- `packages/app/src/halo-brand.ts` — reactive titles
- `packages/app/e2e/halo-colors.spec.ts` — acceptance suite