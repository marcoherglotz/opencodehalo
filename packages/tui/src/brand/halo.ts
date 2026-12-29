// The TUI wordmark follows the instance's halo.color the same way the web shell does: the
// fire gradient is sampled per selected color instead of staying fixed at red. The palette
// hex table in @opencode/ui/brand/palette is the frozen contract; red reproduces the TUI's
// original fire rows byte-for-byte (pinned by test/halo.test.ts).
//
// The color resolves per process start: the epilogue writes plain stdout at exit and the
// home logo renders once, so a config change needs a TUI restart to show up — documented in
// README-HALO §1.8. `oc mini`'s exit banner keeps following the run theme by design.

import { readFileSync, statSync } from "node:fs"
import path from "node:path"
import { parse } from "jsonc-parser"
import {
  HALO_COLORS,
  defaultHaloColor,
  isHaloColorId,
  type HaloColor,
  type HaloColorId,
} from "@opencode/ui/brand/palette"
import { Global } from "@opencode/util/global"

const ROWS = 7

function rgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function hexof(channels: [number, number, number]) {
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`
}

// The sampling rule of packages/tui/script/gen-logo.py: the gradient runs top -> mid (at 45 %)
// -> bottom over a y range of 0..36, and every wordmark row is sampled at its centre
// (y = 6r + 3, the last row clamps to the bottom stop). Math.round agrees with the Python
// generator on every red row — no channel lands on a .5 tie — so red stays byte-identical.
export function haloFireRows(color: HaloColor): string[] {
  const stops: [number, [number, number, number]][] = [
    [0.0, rgb(color.top)],
    [0.45, rgb(color.mid)],
    [1.0, rgb(color.bottom)],
  ]
  return Array.from({ length: ROWS }, (_, row) => {
    const t = Math.min(1, Math.max(0, (6 * row + 3) / 36))
    for (let i = 1; i < stops.length; i++) {
      const [t0, c0] = stops[i - 1]
      const [t1, c1] = stops[i]
      if (t <= t1) {
        const k = t1 === t0 ? 0 : (t - t0) / (t1 - t0)
        return hexof([
          Math.round(c0[0] + (c1[0] - c0[0]) * k),
          Math.round(c0[1] + (c1[1] - c0[1]) * k),
          Math.round(c0[2] + (c1[2] - c0[2]) * k),
        ] as [number, number, number])
      }
    }
    return color.bottom
  })
}

// Mirrors packages/cli/src/services/halo-color.ts: the last existing candidate in the config
// directory wins, an unknown or missing id falls back to the default. Synchronous on purpose —
// the callers are a render memo and the exit epilogue, and a broken config must never kill the
// TUI over branding.
export function currentHaloColor(): HaloColorId {
  const directory = process.env.OPENCODE_CONFIG_DIR ?? Global.Path.config
  const candidates = ["opencode.json", "opencode.jsonc"].map((name) => path.join(directory, name))
  const file = candidates.findLast((candidate) => {
    try {
      return statSync(candidate, { throwIfNoEntry: false }) !== undefined
    } catch {
      return false
    }
  })
  if (file === undefined) return defaultHaloColor
  try {
    const halo = (parse(readFileSync(file, "utf8")) as { halo?: { color?: unknown } } | null)?.halo
    const id = halo?.color
    if (typeof id === "string" && isHaloColorId(id)) return id
  } catch {
    // Unreadable or malformed config: the default color stands in.
  }
  return defaultHaloColor
}

/** The seven wordmark row colours for the instance's halo color. */
export function currentHaloFireRows(): string[] {
  return haloFireRows(HALO_COLORS[currentHaloColor()])
}
