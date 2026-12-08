// The selectable Halo brand colors (config key `halo.color`, Settings → Appearance). Each color is the fire
// mark's three vertical gradient stops — bright top, saturated mid at 45 %, dark bottom — plus the `accent`,
// the mid stop for consumers that paint a single hex (pin-board pins, Tetris ghost stroke). The hex table is
// the frozen contract between the generated CSS vars (`halo-colors.css`), the generated favicon and wordmark
// assets (`packages/app/script/gen-halo-colors.ts`) and the config schema; changing a hex means rerunning
// the generator. Red is the original fire and must stay byte-identical.

export type HaloColorId = "red" | "blue" | "green" | "white" | "yellow" | "cyan" | "magenta" | "violet"

export type HaloColor = {
  id: HaloColorId
  /** Bright stop at the top of the gradient. */
  top: string
  /** Saturated stop at 45 % of the gradient. */
  mid: string
  /** Dark stop at the bottom of the gradient. */
  bottom: string
  /** The mid stop: the single hex where a gradient cannot be painted. */
  accent: string
}

export const HALO_COLORS: Record<HaloColorId, HaloColor> = {
  red: { id: "red", top: "#ff5400", mid: "#d90429", bottom: "#660708", accent: "#d90429" },
  blue: { id: "blue", top: "#38a1ff", mid: "#0b5fd0", bottom: "#071f4d", accent: "#0b5fd0" },
  green: { id: "green", top: "#3fd97f", mid: "#12a150", bottom: "#053d26", accent: "#12a150" },
  white: { id: "white", top: "#ffffff", mid: "#d3dae3", bottom: "#7a8494", accent: "#d3dae3" },
  yellow: { id: "yellow", top: "#ffe14d", mid: "#f5b301", bottom: "#7a5200", accent: "#f5b301" },
  cyan: { id: "cyan", top: "#53e6f0", mid: "#06a7c4", bottom: "#0a4a5c", accent: "#06a7c4" },
  magenta: { id: "magenta", top: "#ff6ad5", mid: "#d6008c", bottom: "#4a0536", accent: "#d6008c" },
  violet: { id: "violet", top: "#a78bfa", mid: "#7c3aed", bottom: "#2e1065", accent: "#7c3aed" },
}

export function isHaloColorId(id: string): id is HaloColorId {
  return Object.hasOwn(HALO_COLORS, id)
}

/**
 * The readable ink for text painted on a halo hex: WCAG relative luminance over the sRGB-
 * linearized channels (L = 0.2126R + 0.7152G + 0.0722B), black when L > 0.45 else white.
 * Derived from the frozen hex table instead of a per-entry field, so a palette change
 * re-derives every contrast automatically. Badge contrast is judged on the mid stop, the
 * dominant gradient color.
 */
export function haloInk(hex: string): "#ffffff" | "#000000" {
  const value = Number.parseInt(hex.slice(1), 16)
  const linear = (shift: number) => {
    const channel = ((value >> shift) & 255) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(16) + 0.7152 * linear(8) + 0.0722 * linear(0) > 0.45 ? "#000000" : "#ffffff"
}

// SAFETY: Object.keys of a Record keyed by HaloColorId yields exactly those keys
export const haloColorIds = Object.keys(HALO_COLORS) as HaloColorId[]

/** The classic fire gradient: the default every instance falls back to. */
export const defaultHaloColor: HaloColorId = "red"
