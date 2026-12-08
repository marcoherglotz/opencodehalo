import { Effect, FileSystem, Option } from "effect"
import { parse } from "jsonc-parser"
import os from "node:os"
import path from "node:path"

export const haloColors = ["red", "blue", "green", "white", "yellow", "cyan", "magenta", "violet"] as const
export type HaloColor = (typeof haloColors)[number]
export const defaultHaloColor: HaloColor = "red"

export interface HaloAppearance {
  readonly color: HaloColor
  readonly name?: string
}

// Quotes and control characters would break out of the HTML attribute and the JSON manifest string,
// and a label longer than this stops being a label; anything left after that is a usable name.
function sanitizeName(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f"'<>]/g, "")
    .trim()
    .slice(0, 32)
  return cleaned.length > 0 ? cleaned : undefined
}

// Without an explicit halo.name the machine names itself: the first DNS label of the hostname,
// uppercased (l9 -> L9). An explicit empty string switches the label off.
function derivedName() {
  return sanitizeName(os.hostname().split(".")[0].toUpperCase())
}

// Resolves the instance's halo appearance (color + optional name label) from the global config
// document Config.update writes to: the last existing candidate in the config directory. Cached on
// path + mtime so a config PATCH takes effect on the next request without re-reading the file for
// every asset.
export function createHaloAppearance(fileSystem: FileSystem.FileSystem, directory: string | undefined) {
  let cache: { file: string; mtimeMs: number; appearance: HaloAppearance } | undefined
  return Effect.fn("cli.halo-appearance.get")(function* () {
    if (directory === undefined) return { color: defaultHaloColor, name: derivedName() } satisfies HaloAppearance
    const candidates = yield* Effect.forEach(
      ["opencode.json", "opencode.jsonc"].map((name) => path.join(directory, name)),
      (file) =>
        fileSystem.stat(file).pipe(
          Effect.as(file),
          Effect.catch(() => Effect.succeed(undefined)),
        ),
    )
    const file = candidates.filter((entry) => entry !== undefined).at(-1)
    if (file === undefined) return { color: defaultHaloColor, name: derivedName() } satisfies HaloAppearance
    const stat = yield* fileSystem.stat(file).pipe(Effect.catch(() => Effect.succeed(undefined)))
    const mtimeMs = stat === undefined ? 0 : Option.getOrElse(stat.mtime, () => new Date(0)).getTime()
    if (cache !== undefined && cache.file === file && cache.mtimeMs === mtimeMs) return cache.appearance
    const text = yield* fileSystem.readFileString(file).pipe(Effect.catch(() => Effect.succeed("")))
    const halo = (parse(text) as { halo?: { color?: unknown; name?: unknown } } | null)?.halo
    const appearance = {
      color: haloColors.find((id) => id === halo?.color) ?? defaultHaloColor,
      name: halo?.name === undefined ? derivedName() : sanitizeName(halo.name),
    } satisfies HaloAppearance
    cache = { file, mtimeMs, appearance }
    return appearance
  })
}
