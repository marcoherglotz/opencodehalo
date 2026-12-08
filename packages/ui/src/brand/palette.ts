// The eight selectable Halo brand colors. Each is a vertical gradient (top → mid → bottom) mirroring the
// original fire gradient; `accent` (the mid stop) is the single-hex stand-in for canvas and stroke use.
// The hex table is the frozen contract shared with packages/app/script/gen-halo-colors.ts and the
// generated halo-colors.css; changing it here means regenerating the favicon and brand assets.
export interface HaloColorStops {
  readonly top: string
  readonly mid: string
  readonly bottom: string
  readonly accent: string
}

export const haloColors = {
  red: { top: "#ff5400", mid: "#d90429", bottom: "#660708", accent: "#d90429" },
  blue: { top: "#38a1ff", mid: "#0b5fd0", bottom: "#071f4d", accent: "#0b5fd0" },
  green: { top: "#3fd97f", mid: "#12a150", bottom: "#053d26", accent: "#12a150" },
  white: { top: "#ffffff", mid: "#d3dae3", bottom: "#7a8494", accent: "#d3dae3" },
  yellow: { top: "#ffe14d", mid: "#f5b301", bottom: "#7a5200", accent: "#f5b301" },
  cyan: { top: "#53e6f0", mid: "#06a7c4", bottom: "#0a4a5c", accent: "#06a7c4" },
  magenta: { top: "#ff6ad5", mid: "#d6008c", bottom: "#4a0536", accent: "#d6008c" },
  violet: { top: "#a78bfa", mid: "#7c3aed", bottom: "#2e1065", accent: "#7c3aed" },
} satisfies Record<string, HaloColorStops>

export type HaloColorId = keyof typeof haloColors

// SAFETY: Object.keys of the satisfies Record returns exactly the HaloColorId keys
export const haloColorIds = Object.keys(haloColors) as HaloColorId[]

export const defaultHaloColor: HaloColorId = "red"
