# LoRA Studio

A side-panel image studio for remote [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp)
hosts — shown in the UI as **LoRA Studio**. Three pieces, and the model never enters this
repository's path.

## Architecture

1. **Generator service** on the GPU machine (outside this repo): an sd.cpp service with a
   preset catalog, shared defaults and a bearer-token check. It prepends the feature's
   trigger words when it builds the sd-cli command line — the trigger words never appear in
   the UI.
2. **Core plugin** (`packages/core/src/plugin/lora-studio.ts` + `lora-studio/client.ts`,
   `lora-studio/config.ts`): registers the RPC (`health`, `presets`, `settings`,
   `saveSettings`, `generate`, `status`, `jobs`, `cancel`), polls the job, fetches the
   finished picture into the session's output folder and posts a synthetic notice so the
   chat can show it inline. It also adds the `lora_studio` tool — the agent's own route to
   the same host.
3. **GUI plugin** (`packages/gui-plugins/src/lora-studio/`): the 400 px side panel,
   registered in `renderer.ts` as `lora-studio`. Open command: `ctrl+alt+s` (editable in
   the keybind settings).

The RPC surface plus the `progress` event are shared as one schema contract:
`packages/schema/src/lora-studio.ts` (identifiers carry the `LoraStudio.` prefix).

## The panel

Labelled sections: model picker, LoRA checkboxes with weights, a one-line masked prompt
(CSS text-security, never `type="password"`), and chip rows for every choice (aspect
ratio, long-edge resolution, landscape/portrait, format) that compute the pixel frame on
the 8-pixel grid, with a fixed-width size readout — plus a settings page. Every frame is
tinted from `--halo-fire-accent`, so the panel follows the instance's halo color; checked
boxes fill with it and carry `--halo-ink` so the tick keeps its contrast on any of the
eight colors. The panel is bound to the current session; prompt text is held in the setup
closure only.

## Chat presentation

A finished job posts a synthetic notice whose metadata carries the picture as base64
(`image`/`imageMime`), and both timelines render it inline. `placeNotice` pins completed
`generate_image` and `lora-studio` notices to `separate` — grouped notices hide inside the
collapsed activity group, which is where the "picture never appears in chat" bug lived.

## Config split and privacy contract

- The catalog is `presets.json` on the generator host, shared defaults are `settings.json`
  there, and each machine keeps only a transport bootstrap in
  `<config>/lora-studio.json` (see [configuration.md](../configuration.md)).
- The bearer token is read from the environment (`LORA_STUDIO_TOKEN`) and is never written
  to disk by this feature.
- **A panel prompt never reaches the model and is never logged** — not in a session
  message, job record or file; it lives in memory for the length of the run.
- The generator service strips `iTXt`/`tEXt`/`zTXt` from every PNG it returns, because
  sd-cli otherwise embeds the prompt in the picture.
- Absent config or token is a normal state: the panel reports the host as offline and the
  tool fails with a readable message; nothing else in the app changes.

## Rebase note

`session-timeline-row.tsx` shares its `generatedImage` memo with `generate_image`; the gate
accepts both `metadata.source` values and must keep doing so.