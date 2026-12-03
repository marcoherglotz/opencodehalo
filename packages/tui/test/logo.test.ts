import { expect, test } from "bun:test"
import { brand, cellColor, fit, wordmark } from "../src/logo"

test("the wordmark is the full brand grid: 118 cells wide, 7 rows tall", () => {
  const rows = wordmark("full")
  expect(rows).toHaveLength(7)
  for (const row of rows) expect(row).toHaveLength(118)
})

test("every variant is a left slice of the full grid", () => {
  const full = wordmark("full")
  for (const name of ["openCode", "open", "mark"] as const) {
    for (const [index, row] of wordmark(name).entries()) {
      expect(full[index].startsWith(row)).toBe(true)
    }
  }
})

test("fit picks the widest variant that still fits the terminal", () => {
  expect(fit(200)).toBe("full")
  expect(fit(118)).toBe("full")
  expect(fit(117)).toBe("openCode")
  expect(fit(78)).toBe("openCode")
  expect(fit(77)).toBe("open")
  expect(fit(38)).toBe("open")
  expect(fit(37)).toBe("mark")
  expect(fit(8)).toBe("mark")
  expect(fit(7)).toBeUndefined()
})

test("only the halo columns carry the fire gradient", () => {
  const grey = wordmark("full")
    .map((row) => row.slice(0, 78))
    .join("")
  const halo = wordmark("full")
    .map((row) => row.slice(80))
    .join("")
  expect(grey).not.toContain("F")
  expect(halo).toContain("F")
})

test("the fire ramp runs from hot orange to dark red, one colour per row", () => {
  expect(brand.fire).toHaveLength(7)
  expect(brand.fire[0]).toBe("#f84508")
  expect(brand.fire[6]).toBe("#660708")
  expect(cellColor("F", 0)).toBe(brand.fire[0])
  expect(cellColor("S", 0)).toBe(brand.shadow)
  expect(cellColor("K", 0)).toBe(brand.grey)
})
