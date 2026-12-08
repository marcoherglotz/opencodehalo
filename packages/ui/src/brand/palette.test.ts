import { describe, expect, test } from "bun:test"
import { HALO_COLORS, haloInk, isHaloColorId } from "./palette"

// The frozen contract (docs/halo-colors-plan.md §1): eight ids, three stops each, accent = mid.
const contract = {
  red: { top: "#ff5400", mid: "#d90429", bottom: "#660708" },
  blue: { top: "#38a1ff", mid: "#0b5fd0", bottom: "#071f4d" },
  green: { top: "#3fd97f", mid: "#12a150", bottom: "#053d26" },
  white: { top: "#ffffff", mid: "#d3dae3", bottom: "#7a8494" },
  yellow: { top: "#ffe14d", mid: "#f5b301", bottom: "#7a5200" },
  cyan: { top: "#53e6f0", mid: "#06a7c4", bottom: "#0a4a5c" },
  magenta: { top: "#ff6ad5", mid: "#d6008c", bottom: "#4a0536" },
  violet: { top: "#a78bfa", mid: "#7c3aed", bottom: "#2e1065" },
}

describe("HALO_COLORS", () => {
  test("carries exactly the eight contract ids", () => {
    expect(Object.keys(HALO_COLORS)).toEqual(Object.keys(contract))
  })

  test("pins the frozen hex table", () => {
    for (const [id, stops] of Object.entries(contract)) {
      // SAFETY: `contract` is pinned to the palette's keys by the test above, so every id is a HaloColorId.
      const color = HALO_COLORS[id as keyof typeof HALO_COLORS]
      expect(id).toBe(color.id)
      expect([color.top, color.mid, color.bottom]).toEqual([stops.top, stops.mid, stops.bottom])
    }
  })

  test("every stop is a lowercase 6-digit hex", () => {
    for (const color of Object.values(HALO_COLORS)) {
      for (const stop of [color.top, color.mid, color.bottom, color.accent]) {
        expect(stop).toMatch(/^#[0-9a-f]{6}$/)
      }
    }
  })

  test("the accent is always the mid stop", () => {
    for (const color of Object.values(HALO_COLORS)) {
      expect(color.accent).toBe(color.mid)
    }
  })

  test("red keeps the original fire stops", () => {
    expect(HALO_COLORS.red).toEqual({ id: "red", top: "#ff5400", mid: "#d90429", bottom: "#660708", accent: "#d90429" })
  })
})

// The badge ink is derived from the frozen mids, not stored per entry: bright mids (white, yellow)
// take black ink, every dark fire mid takes white.
describe("haloInk", () => {
  const expected: Record<string, "#ffffff" | "#000000"> = {
    red: "#ffffff",
    blue: "#ffffff",
    green: "#ffffff",
    white: "#000000",
    yellow: "#000000",
    cyan: "#ffffff",
    magenta: "#ffffff",
    violet: "#ffffff",
  }

  test("judges every palette mid stop", () => {
    for (const [id, ink] of Object.entries(expected)) {
      // SAFETY: the table is pinned to the palette's keys.
      expect(haloInk(HALO_COLORS[id as keyof typeof HALO_COLORS].mid), `${id} mid`).toBe(ink)
    }
  })
})

describe("isHaloColorId", () => {  test("accepts every id", () => {
    for (const id of Object.keys(HALO_COLORS)) {
      expect(isHaloColorId(id)).toBe(true)
    }
  })

  test("rejects everything else", () => {
    for (const value of ["", "orange", "RED", "red ", "halo"]) {
      expect(isHaloColorId(value)).toBe(false)
    }
  })
})
