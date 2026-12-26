import { Button } from "@opencode/ui/button"
import { Badge } from "@opencode/ui/badge"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { showToast } from "@/shell/notifications/toast"
import { popularProviders, useProviders } from "@/providers/catalog/providers"
import { useIntegrations } from "@/providers/catalog/integrations"
import { createEffect, createMemo, createSignal, on, untrack, type Component, For, type JSX, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { DialogConnectProvider, useProviderConnectController } from "@/providers/connect/dialog"
import { ProviderModelIcon } from "@/providers/models/provider-group"
import { SettingsList } from "@/settings/list"
import { SettingsGoUsage } from "./go-usage"
import {
  availableProviders,
  connectedProviders,
  createSettingsProvidersState,
  transitionSettingsProviders,
  type SettingsProvidersEffect,
  type SettingsProvidersEvent,
} from "./machine"
import "@/settings/settings.css"

type ProviderSource = "env" | "api" | "account" | "config" | "custom"

type ProviderItem = ReturnType<ReturnType<typeof useProviders>["connected"]>[number]

export const SettingsProviders: Component<{
  directory: string | undefined
  onSelectProvider?: (providerID: string) => void
  headerAction?: JSX.Element
}> = (props) => {
  const dialog = useDialog()
  const language = useLanguage()
  const serverSdk = useServerSDK()
  const data = useData()
  const providers = useProviders(() => props.directory)
  const integrations = useIntegrations(() => props.directory)
  const providerConnect = useProviderConnectController()

  const [pageState, setPageState] = createSignal(createSettingsProvidersState<ProviderItem>())

  const dispatch = (event: SettingsProvidersEvent<ProviderItem>) => {
    const result = transitionSettingsProviders(untrack(pageState), event)
    setPageState(result.state)
    result.effects.forEach(
      (effect) => void Promise.try(() => run(effect)).catch((cause: unknown) => console.error(cause)),
    )
  }

  // Results that arrive after Settings closes still report through a toast, as the user asked for the change.
  const run = (effect: SettingsProvidersEffect) => {
    if (effect.type === "dialog.open") {
      providerConnect.select(effect.provider)
      void dialog.show(
        () => (
          <DialogConnectProvider
            directory={props.directory}
            defaultLocation={props.directory === undefined}
            controller={providerConnect}
            onConnected={(providerID) => dispatch({ type: "provider.reconnected", providerID })}
          />
        ),
        () => dispatch({ type: "dialog.closed", attempt: effect.attempt }),
      )

      return
    }

    if (effect.type === "catalog.refresh") {
      const location = props.directory ? { directory: props.directory } : undefined
      data.location.integration.invalidate(location)
      data.location.provider.invalidate(location)
      data.location.model.invalidate(location)
      void Promise.all([
        data.location.integration.sync(location),
        data.location.provider.sync(location),
        data.location.model.sync(location),
      ])
        .catch(() => undefined)
        .finally(() => dispatch({ type: "dialog.refresh.settled", attempt: effect.attempt }))

      return
    }

    // The actions toast their own request failures; anything else they throw still settles the menus.
    if (effect.type === "account.activate.run" || effect.type === "account.remove.run") {
      const request =
        effect.type === "account.activate.run"
          ? serverSdk.api.credential.activate({ credentialID: effect.account.id })
          : serverSdk.api.credential.remove({ credentialID: effect.account.id })
      void Promise.resolve(request)
        .catch((error) =>
          showToast({ title: language.t("common.requestFailed"), description: formatServerError(error, language.t) }),
        )
        .finally(() => dispatch({ type: "account.settled", attempt: effect.attempt }))

      return
    }

    if (effect.type === "disconnect.run") {
      void serverSdk.api.integration
        .get({
          integrationID: effect.integrationID,
          location: props.directory ? { directory: props.directory } : undefined,
        })
        .then(async (integration) => {
          const credentials = integration.data?.connections.filter((item) => item.type === "credential") ?? []

          if (credentials.length === 0) {
            dispatch({ type: "disconnect.failed", attempt: effect.attempt, reason: { kind: "no-credentials" } })

            return
          }

          await Promise.all(
            credentials.map((credential) => serverSdk.api.credential.remove({ credentialID: credential.id })),
          )
          dispatch({ type: "disconnect.succeeded", attempt: effect.attempt })
        })
        .catch((error) =>
          dispatch({ type: "disconnect.failed", attempt: effect.attempt, reason: { kind: "request", error } }),
        )

      return
    }

    if (effect.type === "toast.disconnected") {
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("provider.disconnect.toast.disconnected.title", { provider: effect.providerName }),
        description: language.t("provider.disconnect.toast.disconnected.description", {
          provider: effect.providerName,
        }),
      })

      return
    }

    showToast({
      title: language.t("common.requestFailed"),
      description:
        effect.reason.kind === "no-credentials"
          ? language.t("provider.disconnect.toast.noCredentials.description", { provider: effect.providerName })
          : language.tDynamic(
              "provider.disconnect.toast.failed.description",
              formatServerError(effect.reason.error, language.t),
              { provider: effect.providerName },
            ),
    })
  }

  // The lookup follows `integrationID` rather than the provider id, so providers sharing an
  // integration resolve to the same connection state.
  const integration = (item: ProviderItem) => {
    const id = item.integrationID ?? item.id

    return integrations.list().find((entry) => entry.id === id)
  }

  // The list stays as it was while the dialog connects, so a new sign-in that briefly drops
  // providers from the catalog can't flash rows behind the dialog.
  const connect = (provider?: string) => dispatch({ type: "dialog.opened", provider, catalog: untrack(available) })

  const liveAvailable = createMemo(() => providers.connected())

  const available = createMemo(() => availableProviders(pageState(), liveAvailable()))

  // Tells the machine which providers the server catalog lists, so a confirmed removal stops hiding a
  // provider once the server drops it and shows it again if it is later reconnected.
  createEffect(
    on(
      () => available().map((item) => item.id),
      (providerIDs) => dispatch({ type: "catalog.synced", providerIDs }),
    ),
  )

  const connected = createMemo(() => connectedProviders(pageState(), available()))

  const popular = createMemo(() => {
    const connectedIDs = new Set(connected().map((p) => p.id))
    const items = providers.popular().filter((p) => !connectedIDs.has(p.id))

    items.sort((a, b) => popularProviders.indexOf(a.id) - popularProviders.indexOf(b.id))

    return items
  })

  // Connection state comes from the integration list like the TUI: credential
  // connections mean an API key or an account login, env connections mean detected
  // environment variables, and a connectionless integration is config-provided.
  const source = (item: ProviderItem): ProviderSource | undefined => {
    const current = integration(item)
    const credential = current?.connections.find((connection) => connection.type === "credential")

    if (credential) return credential.method === "key" ? "api" : "account"

    if (current?.connections.some((connection) => connection.type === "env")) return "env"

    if (current) return "config"

    if (!("source" in item)) return
    const value = item.source

    if (value === "env" || value === "api" || value === "config" || value === "custom") return value

    return
  }

  const type = (item: ProviderItem) => {
    const current = source(item)

    if (current === "env") return language.t("settings.providers.tag.environment")

    if (current === "api") return language.t("provider.connect.method.apiKey")

    if (current === "account") return language.t("settings.providers.tag.account")

    if (current === "config") return language.t("settings.providers.tag.config")

    if (current === "custom") return language.t("settings.providers.tag.custom")

    return language.t("settings.providers.tag.other")
  }

  const canDisconnect = (item: ProviderItem) => {
    const current = integration(item)

    if (current) return current.connections.some((connection) => connection.type === "credential")
    const currentSource = source(item)

    return currentSource !== "env" && currentSource !== "config"
  }

  const disconnect = (item: ProviderItem, name: string) => {
    void dialog.push(() => (
      <DialogConfirmProviderRemoval
        title={language.t("settings.providers.disconnect.title", { provider: name })}
        description={language.t("settings.providers.disconnect.description")}
        action={language.t("common.disconnect")}
        onConfirm={() =>
          dispatch({
            type: "disconnect.requested",
            providerIDs: [item.id],
            integrationID: item.integrationID ?? item.id,
            providerName: name,
          })
        }
      />
    ))
  }

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex min-w-0 flex-col gap-1">
            <h2 class="settings-tab-title">{language.t("settings.providers.title")}</h2>
            <span class="text-11-regular text-v2-text-text-muted">{language.t("settings.providers.description")}</span>
          </div>
          <div class="settings-tab-header-actions">{props.headerAction}</div>
        </div>
      </div>

      <div class="settings-tab-body settings-tab-body--sectioned settings-providers">
        <div class="settings-section" data-component="connected-providers-section">
          <h3 class="settings-section-title">{language.t("settings.providers.section.connected")}</h3>
          <SettingsList variant="catalog">
            <Show
              when={connected().length > 0}
              fallback={<div class="settings-provider-empty">{language.t("settings.providers.connected.empty")}</div>}
            >
              <For each={connected()}>
                {(item) => (
                  <div class="settings-provider-row group">
                    <div class="settings-provider-lead">
                      <ProviderModelIcon provider={item} class="settings-provider-icon shrink-0" />

                      <div class="settings-provider-main">
                        <span class="settings-provider-name truncate">{item.name}</span>
                        <Badge>{type(item)}</Badge>
                      </div>
                    </div>
                    <Show when={item.id === "opencode-go"}>
                      <SettingsGoUsage directory={props.directory} />
                    </Show>
                    <Show
                      when={canDisconnect(item)}
                      fallback={
                        <span class="settings-provider-env-hint">
                          {language.t("settings.providers.connected.environmentDescription")}
                        </span>
                      }
                    >
                      <Show
                        when={integration(item)?.connections.find((c) => c.type === "credential")?.status}
                        fallback={
                          <Button size="normal" variant="ghost-muted" onClick={() => disconnect(item, item.name)}>
                            {language.t("common.disconnect")}
                          </Button>
                        }
                      >
                        {(status) => (
                          <Button
                            size="normal"
                            variant="ghost-muted"
                            class="text-[var(--v2-state-fg-warning)]"
                            title={status().message}
                            onClick={() => connect(item.id)}
                          >
                            {language.t("dialog.provider.needsSignIn")}
                          </Button>
                        )}
                      </Show>
                    </Show>
                  </div>
                )}
              </For>
            </Show>
          </SettingsList>
        </div>

        <div class="settings-section">
          <h3 class="settings-section-title">{language.t("settings.providers.section.popular")}</h3>
          <SettingsList variant="catalog">
            <For each={popular()}>
              {(item) => (
                <div class="settings-provider-row">
                  <div class="settings-provider-lead">
                    <ProviderModelIcon provider={item} class="settings-provider-icon shrink-0" />

                    <div class="settings-provider-copy">
                      <div class="settings-provider-main">
                        <span class="settings-provider-name">{item.name}</span>
                      </div>
                    </div>
                  </div>
                  <Button size="normal" variant="neutral" icon="plus" onClick={() => connect(item.id)}>
                    {language.t("common.connect")}
                  </Button>
                </div>
              )}
            </For>
          </SettingsList>

          <button type="button" class="settings-providers-view-all" onClick={() => connect()}>
            {language.t("dialog.provider.viewAll")}
          </button>
        </div>
      </div>
    </>
  )
}

// The row leaves the list as soon as the removal starts, so the dialog closes before the request settles.
function DialogConfirmProviderRemoval(props: {
  title: string
  description: string
  action: string
  onConfirm: () => void
}) {
  const dialog = useDialog()
  const language = useLanguage()

  const confirm = () => {
    if (dialog.closing) return
    dialog.close()
    props.onConfirm()
  }

  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup title={props.title} description={props.description} />
      </DialogHeader>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={dialog.closing} onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button variant="danger" disabled={dialog.closing} onClick={confirm}>
          {props.action}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
