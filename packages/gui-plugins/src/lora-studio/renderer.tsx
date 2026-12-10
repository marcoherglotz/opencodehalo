import { lazy, Suspense } from "solid-js"
import {
  Command,
  Panel,
  SettingsPage,
  Style,
  type Command as CommandEntry,
  type PanelTab,
  type Plugin,
} from "@opencode/plugin/gui"
import styles from "./lora-studio.css?inline"
import type definition from "./index"
import type { HeldReference } from "./model"

/**
 * lora-studio's window side: a side-panel tab that drives the generator host, the command that opens
 * it, and the settings page that configures both. The panel is listed only once it is open, so a
 * session that never asked for it shows nothing.
 */
const setup: Plugin.Setup<typeof definition> = (ctx) => {
  const StudioPanel = lazy(() => import("./panel"))
  const StudioSettings = lazy(() => import("./settings"))
  const key = (id: string) => `${ctx.id}:${id}`

  ctx.add(Style, styles)

  // Prompt text kept between panel opens of this window, per session; `clearOnClose` drops it.
  const held = new Map<string, string>()
  // Reference pictures follow the same rule and lifetime as the held prompts.
  const heldRefs = new Map<string, HeldReference>()

  // One tab object per session, reused so a session switch does not render the label again.
  const tabs = new Map<string, PanelTab>()

  const tab = (session: { key: string }): PanelTab => {
    const existing = tabs.get(session.key)

    if (existing) return existing

    const created: PanelTab = {
      id: "studio",
      get title() {
        return ctx.t("tab.title")
      },
    }

    tabs.set(session.key, created)

    return created
  }

  ctx.add(Command, (): CommandEntry | undefined => {
    const session = ctx.sessions.current()

    if (!session) return

    return {
      id: "generate",
      get title() {
        return ctx.t("command.generate")
      },
      get group() {
        return ctx.t("command.category")
      },
      section: "session",
      // mod+l is the browser's address bar, and the AMD overlay on r9 eats mod+shift+* — so this
      // follows the app's own plugin convention (ctrl+alt+p/r/t/b for the other panels): S for Studio.
      bind: "ctrl+alt+s",
      editable: true,
      run: () => ctx.layout.open(key("studio"), session, { tab: "open" }),
    }
  })

  ctx.add(Panel, {
    id: "studio",
    region: "side",
    // The form is a column of labelled sections; a conversation-wide pane would only stretch them.
    width: 400,
    mobile: {
      get title() {
        return ctx.t("tab.title")
      },
      order: 40,
      kind: "menu",
      icon: "photo",
      cached: true,
    },
    list: (input) => (input.open.includes("studio") ? [tab(input.session)] : []),
    render: (props) => (
      <Suspense>
        <StudioPanel session={props.session} held={held} heldRefs={heldRefs} />
      </Suspense>
    ),
  })

  ctx.add(SettingsPage, {
    id: "lora-studio",
    icon: "photo",
    get title() {
      return ctx.t("settings.title")
    },
    entries: [
      {
        id: "settings-lora-studio-connection",
        title: ctx.t("settings.connection"),
        keywords: "lora studio lora-studio generator host address url port token q9 sd.cpp",
      },
      {
        id: "settings-lora-studio-defaults",
        title: ctx.t("settings.defaults"),
        keywords: "steps cfg seed size format preset default",
      },
      {
        id: "settings-lora-studio-privacy",
        title: ctx.t("settings.privacy"),
        keywords: "prompt mask dots clear close chat keep hide privacy",
      },
      {
        id: "settings-lora-studio-panel",
        title: ctx.t("settings.panel"),
        keywords: "lora studio shortcut keybind key binding open panel ctrl alt s combination",
      },
    ],
    render: () => (
      <Suspense>
        <StudioSettings />
      </Suspense>
    ),
  })
}

export default setup
