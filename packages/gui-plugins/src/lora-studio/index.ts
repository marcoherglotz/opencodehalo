import { Plugin, Store } from "@opencode/plugin/gui"
import { Schema } from "effect"
import en from "./i18n/en"

/**
 * What the panel remembers between runs. There is deliberately no prompt field: a prompt must not
 * reach the plugin store, so a stray write cannot leak one.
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
    }),
  },
  i18n: { en },
})
