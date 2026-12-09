import { Plugin, Store } from "@opencode/plugin/gui"
import { Schema } from "effect"
import en from "./i18n/en"
import studio from "./icons/studio.svg?raw"

/**
 * What the panel remembers between runs. There is deliberately no prompt field: a prompt must not
 * reach the plugin store, so a stray write cannot leak one.
 */
const Ui = Schema.Struct({
  preset: Schema.String,
  width: Schema.Number,
  height: Schema.Number,
  format: Schema.String,
  steps: Schema.Number,
  cfg: Schema.String,
  seed: Schema.Number,
  mask: Schema.Boolean,
  showInChat: Schema.Boolean,
})

export type UiPrefs = Schema.Schema.Type<typeof Ui>

export default Plugin.define({
  icons: { studio },
  stores: {
    ui: Store.global(Ui, {
      preset: "krea2-turbo",
      width: 1024,
      height: 1024,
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
