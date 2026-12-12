import { expect, test } from "bun:test"
import { readSessionMarker, withSessionMarker } from "./session-marker"

test("the marker reads a palette color and nothing else", () => {
  expect(readSessionMarker({ "halo.marker": "violet" })).toBe("violet")
  expect(readSessionMarker(undefined)).toBeUndefined()
  expect(readSessionMarker({})).toBeUndefined()
  expect(readSessionMarker({ instructions: { initial: true } })).toBeUndefined()
  // A value outside the palette would index HALO_COLORS with undefined; the reader rejects it.
  expect(readSessionMarker({ "halo.marker": "neon" })).toBeUndefined()
  expect(readSessionMarker({ "halo.marker": 42 })).toBeUndefined()
})

test("the marker write merges into the record the server replaces whole", () => {
  // The server stores the update as the complete metadata record, so a write that dropped the other keys would
  // erase whatever else lives on the session (e.g. the instruction-state marker).
  expect(withSessionMarker({ instructions: { initial: true } }, "blue")).toEqual({
    instructions: { initial: true },
    "halo.marker": "blue",
  })
  expect(withSessionMarker(undefined, "red")).toEqual({ "halo.marker": "red" })
})

test("clearing the marker removes only the marker key", () => {
  expect(withSessionMarker({ "halo.marker": "blue", keep: 1 }, undefined)).toEqual({ keep: 1 })
  expect(withSessionMarker(undefined, undefined)).toEqual({})
})

test("the marker write never mutates the record it was given", () => {
  const input = { "halo.marker": "blue", keep: 1 }

  withSessionMarker(input, "red")

  expect(input).toEqual({ "halo.marker": "blue", keep: 1 })
})