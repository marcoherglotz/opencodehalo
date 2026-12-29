import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { HALO_COLORS } from "@opencode/ui/brand/palette"
import { brand } from "../src/logo"
import { currentHaloColor, haloFireRows } from "../src/brand/halo"

test("red reproduces the frozen fire table byte-for-byte", () => {
  expect(haloFireRows(HALO_COLORS.red)).toEqual([...brand.fire])
})

test("every color samples seven rows and ends exactly at the bottom stop", () => {
  for (const color of Object.values(HALO_COLORS)) {
    const rows = haloFireRows(color)
    expect(rows).toHaveLength(7)
    for (const row of rows) expect(row).toMatch(/^#[0-9a-f]{6}$/)
    expect(rows[6]).toBe(color.bottom)
  }
})

test("blue row 0 matches the hand-computed gen-logo.py sample", () => {
  // t = 3/36, k = t/0.45; R 56→11, G 161→95, B 255→208 lerped per channel and rounded.
  expect(haloFireRows(HALO_COLORS.blue)[0]).toBe("#3095f6")
})

test("currentHaloColor reads the instance config, last candidate wins, unknown falls back", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "halo-color-"))
  const previous = process.env.OPENCODE_CONFIG_DIR
  try {
    process.env.OPENCODE_CONFIG_DIR = dir
    expect(currentHaloColor()).toBe("red") // no config file at all
    writeFileSync(path.join(dir, "opencode.json"), '{"halo":{"color":"cyan"}}')
    expect(currentHaloColor()).toBe("cyan")
    writeFileSync(path.join(dir, "opencode.json"), '{"halo":{"color":"not-a-color"}}')
    expect(currentHaloColor()).toBe("red") // unknown id → default
    writeFileSync(path.join(dir, "opencode.jsonc"), "{ /* comment */ \"halo\": { \"color\": \"violet\" }, }")
    expect(currentHaloColor()).toBe("violet") // .jsonc is the last existing candidate
    rmSync(path.join(dir, "opencode.jsonc"))
    expect(currentHaloColor()).toBe("red") // nothing left to read
  } finally {
    if (previous === undefined) delete process.env.OPENCODE_CONFIG_DIR
    else process.env.OPENCODE_CONFIG_DIR = previous
    rmSync(dir, { recursive: true, force: true })
  }
})
