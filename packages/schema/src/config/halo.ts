export * as ConfigHalo from "./halo.js"

import { Schema } from "effect"
import { optional } from "../schema.js"

export const Color = Schema.Literals(["red", "blue", "green", "white", "yellow", "cyan", "magenta", "violet"]).annotate(
  {
    identifier: "ConfigHalo.Color",
    description: "Brand gradient color of the halo wordmark, favicon and easter eggs on this instance",
  },
)
export type Color = typeof Color.Type

export class Info extends Schema.Class<Info>("ConfigHalo.Info")({
  color: Color.pipe(optional).annotate({
    description: "Halo brand color for this instance; defaults to red, the classic fire gradient",
  }),
}) {}
