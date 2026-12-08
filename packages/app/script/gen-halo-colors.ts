#!/usr/bin/env bun

// Regenerates every Halo color asset from packages/ui/src/brand/palette.ts:
//
//     bun packages/app/script/gen-halo-colors.ts
//
// The fire gradient is exactly the three hex stops #ff5400 / #d90429 / #660708 in the master SVGs, so a
// recolor is a stop-by-stop hex replacement; the delivered PNG sizes are direct rsvg-convert renders of
// these SVGs (verified pixel-identical against the shipped red assets) and the .ico carries PNG entries at
// 16/24/32/48/64/256, the small sizes BOX-downscaled from the 256 render — the recipe that reproduces the
// shipped icon.ico pixel for pixel. Output is deterministic: a rerun rewrites byte-identical files.
//
// Layout (frozen contract, docs/halo-colors-plan.md §3.3):
//   packages/desktop/icons/<channel>/<color>/  favicon.ico, apple-touch-icon.png (180),
//                                              web-app-manifest-192x192.png, web-app-manifest-512x512.png,
//                                              master-512.png (512², black plate removed) — per channel
//   packages/app/public/brand/<color>/         favicon.svg + both wordmark SVGs, recolored
//   packages/ui/src/brand/halo-colors.css      the [data-halo-color] custom properties
//
// Requires rsvg-convert on PATH and python3 with Pillow (python3 -m pip install --user pillow).

import { $ } from "bun"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { HALO_COLORS, haloInk } from "../../ui/src/brand/palette"
import type { HaloColor } from "../../ui/src/brand/palette"

const repo = path.resolve(import.meta.dirname, "../../..")

const brandDir = path.join(repo, "packages/app/public/brand")

const channels = ["dev", "beta", "prod"]

const delivered = [
  "favicon.ico",
  "apple-touch-icon.png",
  "web-app-manifest-192x192.png",
  "web-app-manifest-512x512.png",
  "master-512.png",
]

const wordmarks = ["opencode-halo-wordmark-grey.svg", "opencode-halo-wordmark-white.svg"]

// Red is the shipped brand: its delivered files are byte copies of the originals (the same sources
// vite.icons embeds today), so the classic favicon stays byte-identical across regenerations. Only
// master-512.png is new for red and gets rendered like every other color.
const redOriginals = new Map([
  ["favicon.ico", "icon.ico"],
  ["apple-touch-icon.png", "ios/AppIcon-60x60@3x.png"],
  ["web-app-manifest-192x192.png", "android/mipmap-xxxhdpi/ic_launcher.png"],
  ["web-app-manifest-512x512.png", "icon.png"],
])

const fireStops = new Map([
  [HALO_COLORS.red.top, "top"],
  [HALO_COLORS.red.mid, "mid"],
  [HALO_COLORS.red.bottom, "bottom"],
] as const)

const firePattern = new RegExp([...fireStops.keys()].join("|"), "gi")

const recolor = (svg: string, color: HaloColor) =>
  svg.replace(firePattern, (hex) => {
    const stop = fireStops.get(hex.toLowerCase())

    if (stop === undefined) throw new Error(`unexpected fire stop: ${hex}`)

    return color[stop]
  })

// The master PNG shows the mark without the favicon's black plate; the plate is the SVG's only #000000 fill.
const withoutPlate = (svg: string) => {
  const plate = 'style="fill:#000000;'

  if (svg.split(plate).length !== 2) throw new Error("favicon.svg must carry exactly one black plate rect")

  return svg.replace(plate, 'style="fill:none;')
}

const work = mkdtempSync(path.join(tmpdir(), "halo-colors-"))

try {
  for (const color of Object.values(HALO_COLORS)) {
    const favicon = recolor(readFileSync(path.join(repo, "packages/ui/src/assets/favicon/favicon.svg"), "utf8"), color)

    const svg = (name: string, content: string) => {
      const file = path.join(work, `${color.id}-${name}.svg`)
      writeFileSync(file, content)

      return file
    }

    const render = async (file: string, size: number, name: string) => {
      const out = path.join(work, `${color.id}-${name}.png`)
      await $`rsvg-convert -w ${size} -h ${size} ${file} -o ${out}`.quiet()

      return out
    }

    const brandOut = path.join(brandDir, color.id)
    mkdirSync(brandOut, { recursive: true })
    writeFileSync(path.join(brandOut, "favicon.svg"), favicon)

    for (const name of wordmarks)
      writeFileSync(path.join(brandOut, name), recolor(readFileSync(path.join(brandDir, name), "utf8"), color))

    const plate = svg("plate", favicon)
    await render(plate, 512, "512")
    await render(plate, 180, "180")
    await render(plate, 192, "192")
    await render(plate, 256, "256")
    await render(svg("bare", withoutPlate(favicon)), 512, "512-transparent")
    await $`python3 ${path.join(import.meta.dirname, "halo-colors-raster.py")} ${work} ${color.id}`.quiet()

    for (const channel of channels) {
      const target = path.join(repo, "packages/desktop/icons", channel, color.id)
      mkdirSync(target, { recursive: true })

      for (const name of delivered) {
        const original = color.id === "red" ? redOriginals.get(name) : undefined

        const source =
          original === undefined
            ? path.join(work, color.id, name)
            : path.join(repo, "packages/desktop/icons", channel, original)

        copyFileSync(source, path.join(target, name))
      }
    }
  }

  const block = (color: HaloColor) =>
    `  --halo-fire-top: ${color.top};\n  --halo-fire-mid: ${color.mid};\n  --halo-fire-bottom: ${color.bottom};\n  --halo-fire-accent: ${color.accent};\n  --halo-ink: ${haloInk(color.mid)};`

  const css = [
    "/* Generated by packages/app/script/gen-halo-colors.ts — edit packages/ui/src/brand/palette.ts and rerun. */",
    "",
    `:root {\n${block(HALO_COLORS.red)}\n}`,
    ...Object.values(HALO_COLORS).map((color) => `\n[data-halo-color="${color.id}"] {\n${block(color)}\n}`),
    "",
  ].join("\n")

  writeFileSync(path.join(repo, "packages/ui/src/brand/halo-colors.css"), css)
} finally {
  rmSync(work, { recursive: true, force: true })
}

console.log(`generated ${Object.keys(HALO_COLORS).length} halo colors for channels ${channels.join(", ")}`)
