import { createSignal, Show } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { LoraStudio } from "@opencode/schema/lora-studio"
import { TextInput } from "@opencode/ui/text-input"
import type definition from "./index"

/**
 * The lora-studio settings page. Shared defaults are written to the generator host so every machine
 * reading it agrees; this machine's transport stays in its own bootstrap file.
 */
export default function StudioSettings() {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui

  const [settings, setSettings] = createSignal<LoraStudio.Settings>()
  const [saving, setSaving] = createSignal(false)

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

  const number = (value: string) => {
    const parsed = Number(value)

    return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined
  }

  return (
    <Show when={settings()} fallback={<ui.Loader size="small" />}>
      {(view) => (
        <ui.SettingsLayout title={ctx.t("settings.title")} description={ctx.t("settings.description")}>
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
              <TextInput
                appearance="small"
                value={view().local.outputDir}
                disabled={saving()}
                onInput={(event) => void patch({ local: { outputDir: event.currentTarget.value } })}
              />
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
        </ui.SettingsLayout>
      )}
    </Show>
  )
}
