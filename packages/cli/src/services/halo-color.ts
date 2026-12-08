import { Effect, FileSystem, Option } from "effect"
import { parse } from "jsonc-parser"
import path from "node:path"

export const haloColors = ["red", "blue", "green", "white", "yellow", "cyan", "magenta", "violet"] as const
export type HaloColor = (typeof haloColors)[number]
export const defaultHaloColor: HaloColor = "red"

// Resolves the instance's halo color from the global config document Config.update writes to:
// the last existing candidate in the config directory. Cached on path + mtime so a config PATCH
// takes effect on the next request without re-reading the file for every asset.
export function createHaloColor(fileSystem: FileSystem.FileSystem, directory: string | undefined) {
  let cache: { file: string; mtimeMs: number; color: HaloColor } | undefined
  return Effect.fn("cli.halo-color.get")(function* () {
    if (directory === undefined) return defaultHaloColor
    const candidates = yield* Effect.forEach(
      ["opencode.json", "opencode.jsonc"].map((name) => path.join(directory, name)),
      (file) =>
        fileSystem.stat(file).pipe(
          Effect.as(file),
          Effect.catch(() => Effect.succeed(undefined)),
        ),
    )
    const file = candidates.filter((entry) => entry !== undefined).at(-1)
    if (file === undefined) return defaultHaloColor
    const stat = yield* fileSystem.stat(file).pipe(Effect.catch(() => Effect.succeed(undefined)))
    const mtimeMs = stat === undefined ? 0 : Option.getOrElse(stat.mtime, () => new Date(0)).getTime()
    if (cache !== undefined && cache.file === file && cache.mtimeMs === mtimeMs) return cache.color
    const text = yield* fileSystem.readFileString(file).pipe(Effect.catch(() => Effect.succeed("")))
    const parsed = parse(text) as { halo?: { color?: unknown } } | null
    const color = haloColors.find((id) => id === parsed?.halo?.color) ?? defaultHaloColor
    cache = { file, mtimeMs, color }
    return color
  })
}
