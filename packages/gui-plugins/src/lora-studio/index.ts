import { Plugin, Store } from "@opencode/plugin/gui"
import { Schema } from "effect"
import en from "./i18n/en"

/**
 * What the panel remembers between runs. There is deliberately no live prompt field: a stray write
 * must not leak the text being typed. The one exception is `history` — the last prompts that were
 * actually generated, kept on purpose (Marco's request 2026-12-10) so the field recalls them like
 * a CLI history.
 */
const Ui = Schema.Struct({
  preset: Schema.String,
  width: Schema.Number,
  height: Schema.Number,
  ratio: Schema.String,
  longEdge: Schema.Number,
  portrait: Schema.Boolean,
  format: Schema.String,
  steps: Schema.Number,
  cfg: Schema.String,
  seed: Schema.Number,
  mask: Schema.Boolean,
  showInChat: Schema.Boolean,
  history: Schema.Array(Schema.String),
})

export type UiPrefs = Schema.Schema.Type<typeof Ui>

export default Plugin.define({
  stores: {
    ui: Store.global(Ui, {
      preset: "krea2-turbo",
      width: 1024,
      height: 1024,
      ratio: "1:1",
      longEdge: 1024,
      portrait: false,
      format: "png",
      steps: 8,
      cfg: "1.0",
      seed: -1,
      mask: true,
      showInChat: false,
      history: [],
    }),
  },
  i18n: { en },
})
