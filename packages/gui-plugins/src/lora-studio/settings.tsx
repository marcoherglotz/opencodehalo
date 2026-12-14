import { createEffect, createSignal, onCleanup, Show } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { LoraStudio } from "@opencode/schema/lora-studio"
import { TextInput } from "@opencode/ui/text-input"
import type definition from "./index"

/** The published id of the command that opens the panel; its keybind is what the page rebinds. */
const OPEN_COMMAND = "lora-studio.generate"

const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta"])

/** Turns a keydown into one stroke in the app's keybind syntax ("mod+alt+s"); bare keys are refused. */
function strokeFromEvent(event: KeyboardEvent): string | undefined {
  if (MODIFIERS.has(event.key)) return
  const mac = /mac|iphone|ipad/i.test(navigator.userAgent)
  const parts: string[] = []

  if (mac ? event.metaKey : event.ctrlKey) parts.push("mod")
  if (mac && event.ctrlKey) parts.push("ctrl")
  if (!mac && event.metaKey) parts.push("meta")
  if (event.altKey) parts.push("alt")
  if (event.shiftKey) parts.push("shift")
  if (!parts.length) return

  let key = event.key === " " ? "space" : event.key === "," ? "comma" : event.key.toLowerCase()
  // Alt dead-key layouts print a symbol for a plain letter; the physical code names the letter.
  if (event.altKey && !/^[a-z0-9]$/.test(key) && event.code.startsWith("Key") && event.code.length === 4)
    key = event.code.slice(3).toLowerCase()
  const names: Record<string, string> = {
    arrowup: "up",
    arrowdown: "down",
    arrowleft: "left",
    arrowright: "right",
    esc: "escape",
    enter: "return",
  }

  return [...parts, names[key] ?? key].join("+")
}

/**
 * The lora-studio settings page. Shared defaults are written to the generator host so every machine
 * reading it agrees; this machine's transport stays in its own bootstrap file.
 */
export default function StudioSettings() {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui

  const [settings, setSettings] = createSignal<LoraStudio.Settings>()
  const [saving, setSaving] = createSignal(false)

  // The open shortcut lives in the window's keybind settings, not on the generator host: every
  // machine rebinds its own. While capturing, a window-capture listener answers first — the app's
  // own keymap listens on the document, and its chord must not fire while the user is recording.
  const [capturing, setCapturing] = createSignal(false)
  const shown = () => ctx.keybinds.keybind(OPEN_COMMAND)

  createEffect(() => {
    if (!capturing()) return

    const onKey = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === "Escape") return setCapturing(false)
      if (event.key === "Backspace" || event.key === "Delete") {
        ctx.keybinds.clear(OPEN_COMMAND)
        setCapturing(false)
        return
      }
      const stroke = strokeFromEvent(event)
      if (!stroke) return
      ctx.keybinds.set(OPEN_COMMAND, stroke)
      setCapturing(false)
    }

    window.addEventListener("keydown", onKey, true)
    onCleanup(() => window.removeEventListener("keydown", onKey, true))
  })

  // The settings live on a server, so the page needs one: the routed session's, else the first one.
  const client = () => {
    const session = ctx.sessions.current()

    if (session) return session.server.client

    for (const id of ctx.servers.list()) {
      const server = ctx.servers.get(id)

      if (server) return server.client
    }
  }

  const load = async () => {
    const rpc = client()?.rpc(LoraStudio.Definition)

    if (!rpc) return
    setSettings(await rpc.settings({}))
  }

  const patch = async (next: LoraStudio.SettingsPatch) => {
    const rpc = client()?.rpc(LoraStudio.Definition)

    if (!rpc) return
    setSaving(true)

    try {
      setSettings(await rpc.saveSettings(next))
    } finally {
      setSaving(false)
    }
  }

  void load()

  /** The folder dialog replaces typing the path by hand; an absolute path wins over the session folder. */
  const pickOutputDir = async () => {
    const folder = await ctx.system.pickDirectory({ title: ctx.t("settings.output.pick") })

    if (folder) void patch({ local: { outputDir: folder } })
  }

  const number = (value: string) => {
    const parsed = Number(value)

    return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined
  }

  return (
    <ui.SettingsLayout title={ctx.t("settings.title")} description={ctx.t("settings.description")}>
      <ui.SettingsSection title={ctx.t("settings.panel")}>
        <ui.SettingsRow
          title={ctx.t("settings.shortcut")}
          description={ctx.t(capturing() ? "settings.shortcut.capturing" : "settings.shortcut.description")}
        >
          <div data-slot="shortcut">
            <Show
              when={!capturing()}
              fallback={<span data-slot="shortcut-press">{ctx.t("settings.shortcut.press")}</span>}
            >
              <ui.Keybind keys={shown()} />
              <ui.Button size="small" variant="ghost" onClick={() => setCapturing(true)}>
                {ctx.t("settings.shortcut.change")}
              </ui.Button>
              <ui.Button size="small" variant="ghost-muted" onClick={() => ctx.keybinds.clear(OPEN_COMMAND)}>
                {ctx.t("settings.shortcut.reset")}
              </ui.Button>
            </Show>
            <Show when={capturing()}>
              <ui.Button size="small" variant="ghost" onClick={() => setCapturing(false)}>
                {ctx.t("settings.shortcut.cancel")}
              </ui.Button>
            </Show>
          </div>
        </ui.SettingsRow>
      </ui.SettingsSection>
      <Show when={settings()} fallback={<ui.Loader size="small" />}>
        {(view) => (
          <>
            <ui.SettingsSection
            title={ctx.t("settings.connection")}
            footer={
              <Show when={view().configError}>
                {(error) => <span>{ctx.t("settings.configError", { error: error() })}</span>}
              </Show>
            }
          >
            <ui.SettingsRow title={ctx.t("settings.baseURL")}>
              <TextInput
                appearance="small"
                value={view().local.baseURL}
                disabled={saving()}
                onInput={(event) => void patch({ local: { baseURL: event.currentTarget.value } })}
              />
            </ui.SettingsRow>
            <ui.SettingsRow title={ctx.t("settings.fallbackURL")}>
              <TextInput
                appearance="small"
                value={view().local.fallbackURL ?? ""}
                disabled={saving()}
                onInput={(event) => void patch({ local: { fallbackURL: event.currentTarget.value || null } })}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              title={ctx.t("settings.token")}
              description={
                view().local.tokenSet
                  ? ctx.t("settings.token.set", { env: view().local.tokenEnv })
                  : ctx.t("settings.token.missing", { env: view().local.tokenEnv })
              }
            />
            <ui.SettingsRow title={ctx.t("settings.output")} description={ctx.t("settings.output.description")}>
              <div data-slot="output-folder" class="flex items-center gap-2">
                <TextInput
                  appearance="small"
                  value={view().local.outputDir}
                  disabled={saving()}
                  onInput={(event) => void patch({ local: { outputDir: event.currentTarget.value } })}
                />
                <ui.Button size="small" variant="ghost" disabled={saving()} onClick={() => void pickOutputDir()}>
                  {ctx.t("settings.output.browse")}
                </ui.Button>
              </div>
            </ui.SettingsRow>
          </ui.SettingsSection>

          <ui.SettingsSection title={ctx.t("settings.defaults")}>
            <ui.SettingsRow title={ctx.t("label.steps")}>
              <TextInput
                appearance="small"
                numeric
                value={String(view().server.steps)}
                disabled={saving()}
                onInput={(event) => {
                  const steps = number(event.currentTarget.value)

                  if (steps) void patch({ server: { steps } })
                }}
              />
            </ui.SettingsRow>
            <ui.SettingsRow title={ctx.t("label.cfg")}>
              <TextInput
                appearance="small"
                value={view().server.cfg}
                disabled={saving()}
                onInput={(event) => void patch({ server: { cfg: event.currentTarget.value } })}
              />
            </ui.SettingsRow>
            <ui.SettingsRow title={ctx.t("label.seed")}>
              <TextInput
                appearance="small"
                numeric
                value={String(view().server.seed)}
                disabled={saving()}
                onInput={(event) => {
                  const seed = number(event.currentTarget.value)

                  if (seed !== undefined) void patch({ server: { seed } })
                }}
              />
            </ui.SettingsRow>
          </ui.SettingsSection>

          <ui.SettingsSection title={ctx.t("settings.privacy")}>
            <ui.SettingsRow
              title={ctx.t("settings.maskByDefault")}
              description={ctx.t("settings.maskByDefault.description")}
            >
              <ui.Switch
                label={ctx.t("settings.maskByDefault")}
                hideLabel
                checked={view().ui.maskByDefault}
                onChange={(checked) => void patch({ ui: { maskByDefault: checked } })}
              />
            </ui.SettingsRow>
            <ui.SettingsRow
              title={ctx.t("settings.clearOnClose")}
              description={ctx.t("settings.clearOnClose.description")}
            >
              <ui.Switch
                label={ctx.t("settings.clearOnClose")}
                hideLabel
                checked={view().ui.clearOnClose}
                onChange={(checked) => void patch({ ui: { clearOnClose: checked } })}
              />
            </ui.SettingsRow>
            <ui.SettingsRow title={ctx.t("settings.showInChat")} description={ctx.t("settings.showInChat.description")}>
              <ui.Switch
                label={ctx.t("settings.showInChat")}
                hideLabel
                checked={view().ui.showInChatByDefault}
                onChange={(checked) => void patch({ ui: { showInChatByDefault: checked } })}
              />
            </ui.SettingsRow>
            <ui.SettingsRow title={ctx.t("settings.keepInChat")} description={ctx.t("settings.keepInChat.description")}>
              <ui.Switch
                label={ctx.t("settings.keepInChat")}
                hideLabel
                checked={view().ui.keepInChat}
                onChange={(checked) => void patch({ ui: { keepInChat: checked } })}
              />
            </ui.SettingsRow>
          </ui.SettingsSection>
          </>
        )}
      </Show>
    </ui.SettingsLayout>
  )
}
