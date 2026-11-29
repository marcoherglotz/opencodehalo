import { useDialog } from "@opencode/ui/context/dialog"
import { createEffect, createMemo, createSignal, on, onCleanup, untrack } from "solid-js"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import type { ModelSelection } from "@/providers/models/selection"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { ServerConnection } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { showToast } from "@/shell/notifications/toast"
import { useTabs } from "@/shell/tabs/tabs"
import {
  connectMethods,
  selectProviderConnectView,
  startProviderConnect,
  transitionProviderConnect,
  type ProviderConnectEffect,
  type ProviderConnectEvent,
  type ProviderConnectState,
  type ProviderConnectTransition,
  type ProviderConnectView,
} from "./machine"

export const modelKey = (model: { providerID: string; id: string }) => `${model.providerID}:${model.id}`

export type ModelChoice = { readonly providerID: string; readonly modelID: string }

type Selected = {
  readonly provider: string
  readonly connect: ProviderConnectState
  /** The user picked a model; the dialog is closing. */
  readonly completed: boolean
}

// The dialog's whole lifecycle: the provider list, one provider's sign-in, its models, or gone.
export type ProviderDialogState =
  | { readonly status: "picker" }
  | (Selected & { readonly status: "provider" })
  | (Selected & { readonly status: "models" })
  | { readonly status: "disposed" }

export type ProviderDialogEvent =
  | { readonly type: "provider.selected"; readonly provider: string }
  | { readonly type: "provider.cleared" }
  /** User input for the selected provider's sign-in. */
  | { readonly type: "connect.input"; readonly event: ProviderConnectEvent }
  /** An async sign-in result. `hasModels` comes with `refresh.succeeded`. */
  | {
      readonly type: "connect.result"
      readonly provider: string
      readonly event: ProviderConnectEvent
      readonly hasModels?: boolean
    }
  | { readonly type: "model.confirmed"; readonly selection: ModelChoice }
  /** A breadcrumb in the header: the provider list, or the provider's sign-in methods. */
  | { readonly type: "navigate"; readonly target: "picker" | "methods" }
  | { readonly type: "disposed" }

export type ProviderDialogEffect =
  | { readonly type: "connect.effect"; readonly provider: string; readonly effect: ProviderConnectEffect }
  /** Mirrors the selected provider into the caller's controller. */
  | { readonly type: "controller.sync"; readonly provider: string | undefined }
  | { readonly type: "connected.notify"; readonly provider: string }
  | { readonly type: "toast.connected"; readonly provider: string }
  /** Shows the new connection's models past the picker's "latest per family" default. */
  | { readonly type: "models.reveal" }
  | { readonly type: "model.apply"; readonly selection: ModelChoice }
  | { readonly type: "dialog.close" }

export type ProviderDialogTransition = {
  readonly state: ProviderDialogState
  readonly effects: readonly ProviderDialogEffect[]
}

function unchanged(state: ProviderDialogState, effects: readonly ProviderDialogEffect[] = []): ProviderDialogTransition {
  return { state, effects }
}

// Sign-in effects keep their provider so a late result can be matched to the state that asked for it.
function wrap(provider: string, result: { effects: readonly ProviderConnectEffect[] }): ProviderDialogEffect[] {
  return result.effects.flatMap((effect) =>
    effect.type === "complete" ? [] : [{ type: "connect.effect", provider, effect } as const],
  )
}

// Stops what the provider's sign-in left running: its poll timer and any server attempt still open.
function disposeConnect(state: Selected): ProviderDialogEffect[] {
  return wrap(state.provider, transitionProviderConnect(state.connect, { type: "disposed" }))
}

export function transitionProviderDialog(
  state: ProviderDialogState,
  event: ProviderDialogEvent,
  standalone: boolean,
): ProviderDialogTransition {
  if (event.type === "disposed") {
    const effects = state.status === "provider" || state.status === "models" ? disposeConnect(state) : []

    return { state: { status: "disposed" }, effects }
  }

  if (state.status === "disposed") return unchanged(state)

  if (event.type === "provider.selected") {
    if ((state.status === "provider" || state.status === "models") && state.provider === event.provider)
      return unchanged(state)
    const start = startProviderConnect()

    return {
      state: { status: "provider", provider: event.provider, connect: start.state, completed: false },
      effects: [
        ...(state.status === "provider" || state.status === "models" ? disposeConnect(state) : []),
        { type: "controller.sync", provider: event.provider },
        ...wrap(event.provider, start),
      ],
    }
  }

  if (state.status === "picker") return unchanged(state)
  const selected = state

  if (event.type === "provider.cleared") {
    if (standalone) return unchanged(state)

    return {
      state: { status: "picker" },
      effects: [...disposeConnect(selected), { type: "controller.sync", provider: undefined }],
    }
  }

  if (event.type === "model.confirmed") {
    if (state.status !== "models") return unchanged(state)

    return {
      state: { ...state, completed: true },
      effects: [{ type: "dialog.close" }, { type: "model.apply", selection: event.selection }],
    }
  }

  if (state.status !== "provider") return unchanged(state)

  if (event.type === "navigate") {
    if (event.target === "picker") return transitionProviderDialog(state, { type: "provider.cleared" }, standalone)

    return transitionProviderDialog(state, { type: "connect.input", event: { type: "back" } }, standalone)
  }

  if (event.type === "connect.input") return applyConnect(state, transitionProviderConnect(state.connect, event.event))

  // A result for a provider the dialog has left can still have happened on the server: an attempt it
  // opened late is cancelled, and a credential it saved still reaches the catalogs.
  if (event.provider !== state.provider)
    return unchanged(state, wrap(event.provider, transitionProviderConnect({ status: "disposed" }, event.event)))

  return applyConnect(state, transitionProviderConnect(state.connect, event.event), event.hasModels)
}

// Applies a sign-in transition to the selected provider. A sign-in that completes moves the dialog on:
// to the provider's models when it brought any, or straight to a close when it did not.
function applyConnect(
  state: Extract<ProviderDialogState, { status: "provider" }>,
  result: ProviderConnectTransition,
  hasModels?: boolean,
): ProviderDialogTransition {
  const complete = result.effects.find((effect) => effect.type === "complete")
  const effects = wrap(state.provider, result)

  if (complete === undefined) {
    if (result.state === state.connect) return unchanged(state, effects)

    return { state: { ...state, connect: result.state }, effects }
  }

  const notify: readonly ProviderDialogEffect[] = [
    ...effects,
    { type: "connected.notify", provider: state.provider },
    { type: "toast.connected", provider: state.provider },
  ]

  if (hasModels ?? true)
    return { state: { ...state, status: "models", connect: result.state }, effects: [...notify, { type: "models.reveal" }] }

  return { state: { ...state, completed: true }, effects: [...notify, { type: "dialog.close" }] }
}

/** The header path of a provider step: the provider list, then the provider. A crumb with a `target` links back. */
export type ProviderDialogCrumb =
  | { readonly kind: "root"; readonly target?: "picker" }
  | { readonly kind: "provider"; readonly target?: "methods" }

export type ProviderDialogView = {
  readonly frame: "picker" | "provider" | "models"
  readonly provider: string | undefined
  readonly connect: ProviderConnectView | undefined
  readonly crumbs: readonly ProviderDialogCrumb[]
  readonly completed: boolean
  readonly preventBackdropDismiss: boolean
}

export function selectProviderDialogView(state: ProviderDialogState, standalone: boolean): ProviderDialogView {
  if (state.status === "provider") {
    const connect = selectProviderConnectView(state.connect)
    // With one method there is no method list to go back to, so Back leads to the picker instead.
    const target: "methods" | undefined =
      connect.methods.length > 1 && connect.methodIndex !== undefined ? "methods" : undefined

    return {
      frame: "provider",
      provider: state.provider,
      connect,
      crumbs: [
        { kind: "root", target: standalone ? undefined : "picker" },
        ...(target ? [{ kind: "provider" as const, target }] : []),
      ],
      completed: state.completed,
      // Closing on a stray backdrop click would abandon a sign-in the user is finishing in the browser.
      preventBackdropDismiss: connect.authorizing && !state.completed,
    }
  }

  if (state.status === "models")
    return {
      frame: "models",
      provider: state.provider,
      connect: selectProviderConnectView(state.connect),
      crumbs: [],
      completed: state.completed,
      preventBackdropDismiss: false,
    }

  return {
    frame: "picker",
    provider: undefined,
    connect: undefined,
    crumbs: [],
    completed: false,
    preventBackdropDismiss: false,
  }
}

export function createProviderDialogController(options: {
  /** The Location a sign-in belongs to, fixed when the dialog opens. */
  directory: string | undefined
  standalone: boolean
  /** The caller's selected provider; the dialog follows it and writes its own selection back. */
  selected: () => string | undefined
  onSelect: (provider: string | undefined) => void
  selection?: ModelSelection
  onConnected?: (provider: string) => void
}) {
  const language = useLanguage()
  const platform = usePlatform()
  const serverSDK = useServerSDK()
  const data = useData()
  const global = useGlobal()
  const tabs = useTabs()
  const dialog = useDialog()
  const directory = () => options.directory
  const location = options.directory ? { directory: options.directory } : undefined
  const providers = useProviders(directory)
  const integrations = useIntegrations(directory)
  // Not createResource: the dialog is owned by whichever page opened it, so reading a pending
  // resource here would suspend that page's <Suspense> and blank the screen behind the dialog.
  const [machine, setMachine] = createSignal<ProviderDialogState>({ status: "picker" })
  const queue: ProviderDialogEvent[] = []
  let draining = false
  // The machine decides when polling stops; this only holds the timer.
  let pollTimer: ReturnType<typeof setTimeout> | undefined

  const provider = createMemo(() => {
    const state = machine()

    return state.status === "provider" || state.status === "models" ? state.provider : undefined
  })

  const providerName = createMemo(() => {
    const id = provider()

    if (!id) return ""

    return integrations.list().find((item) => item.id === id)?.name ?? providers.all().get(id)?.name ?? id
  })

  const connectionProviders = createMemo(() => {
    const id = provider()

    if (!id) return []

    return (data.location.provider.list(location) ?? []).filter((item) => item.id === id || item.integrationID === id)
  })

  const connectionModels = createMemo(() => {
    const ids = new Set(connectionProviders().map((item) => item.id))

    return (data.location.model.list(location) ?? []).filter(
      (model) => ids.has(model.providerID) && model.enabled && model.status !== "deprecated",
    )
  })

  const connectionGroups = createMemo(() => {
    const models = connectionModels()

    return connectionProviders()
      .map((item) => ({ provider: item, models: models.filter((model) => model.providerID === item.id) }))
      .filter((group) => group.models.length > 0)
  })

  const view = createMemo(() => selectProviderDialogView(machine(), options.standalone))

  // Effects run in order and one that throws cannot stop the events queued after it.
  const dispatch = (event: ProviderDialogEvent) => {
    queue.push(event)

    if (draining) return
    draining = true

    try {
      while (queue.length > 0) {
        try {
          const result = transitionProviderDialog(untrack(machine), queue[0], options.standalone)
          setMachine(result.state)
          result.effects.forEach((effect) => void Promise.try(() => run(effect)).catch(console.error))
        } finally {
          queue.shift()
        }
      }
    } finally {
      draining = false
    }
  }

  const run = (effect: ProviderDialogEffect) => {
    if (effect.type === "connect.effect") return runConnect(effect.provider, effect.effect)

    if (effect.type === "controller.sync") return options.onSelect(effect.provider)

    if (effect.type === "connected.notify") return options.onConnected?.(effect.provider)

    if (effect.type === "models.reveal")
      return global.models.show(
        connectionModels().map((model) => ({ providerID: model.providerID, modelID: model.id })),
      )

    if (effect.type === "toast.connected") {
      const name = providerName()
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("provider.connect.toast.connected.title", { provider: name }),
        description:
          connectionModels().length > 0
            ? language.t("provider.connect.toast.connected.description", { provider: name })
            : undefined,
      })

      return
    }

    if (effect.type === "model.apply") {
      if (options.selection) return options.selection.set(effect.selection)
      void tabs.newDraft(
        {
          server: ServerConnection.key(serverSDK.server),
          directory: options.directory ?? data.location.default().directory,
        },
        undefined,
        effect.selection,
      )

      return
    }

    if (effect.type === "dialog.close") return dialog.close()
  }

  const runConnect = (integrationID: string, effect: ProviderConnectEffect) => {
    const result = (event: ProviderConnectEvent, hasModels?: boolean) =>
      dispatch({ type: "connect.result", provider: integrationID, event, hasModels })

    if (effect.type === "load") {
      void serverSDK.api.integration
        .get({ integrationID, location })
        .then((response) => response.data)
        .catch(() => undefined)
        .then((integration) =>
          result({
            type: "integration.loaded",
            attempt: effect.attempt,
            // An integration the server could not describe can still take an API key; one it describes
            // without interactive methods (environment only) has nothing to connect here.
            catalog: {
              integration,
              methods: integration
                ? connectMethods(integration)
                : [{ type: "key", label: language.t("provider.connect.method.apiKey") }],
            },
            // The machine decides from its step whether a lone method starts on its own.
            manual: false,
          }),
        )

      return
    }

    if (effect.type === "start") return start(effect, integrationID, result)

    if (effect.type === "open.browser") {
      void Promise.resolve()
        .then(() => {
          if (platform.openBrowser) return platform.openBrowser(effect.url)
          platform.openExternal(effect.url)

          return true
        })
        .catch(() => false)
        .then((opened) => result({ type: "browser.opened", attemptID: effect.attemptID, opened }))

      return
    }

    // Desktop opens the browser over IPC, which can hang; a launch that does not answer in time counts as failed, so
    // the form shows the link to open by hand.
    if (effect.type === "form.open.browser") {
      const timeout = Promise.withResolvers<boolean>()
      const timer = setTimeout(() => timeout.resolve(false), effect.timeoutMs)
      void Promise.race([
        Promise.try(() => {
          if (platform.openBrowser) return platform.openBrowser(effect.url)
          platform.openExternal(effect.url)

          return true
        }).catch(() => false),
        timeout.promise,
      ]).then((opened) => {
        clearTimeout(timer)
        result({ type: "form.browser.opened", attempt: effect.attempt, browser: effect.browser, opened })
      })

      return
    }

    if (effect.type === "poll") {
      clearTimeout(pollTimer)
      pollTimer = undefined

      if (!effect.delay) return poll(effect, integrationID, result)
      pollTimer = setTimeout(() => poll(effect, integrationID, result), effect.signIn.kind === "command" ? 500 : 1_000)

      return
    }

    if (effect.type === "poll.stop") {
      clearTimeout(pollTimer)
      pollTimer = undefined

      return
    }

    if (effect.type === "cancel") {
      const request = { integrationID, attemptID: effect.attemptID, location }

      const cancel: Promise<unknown> =
        effect.target === "command"
          ? serverSDK.api.integration.command.cancel(request)
          : serverSDK.api.integration.oauth.cancel(request)

      void cancel.catch(() => undefined)

      return
    }

    if (effect.type === "submit") {
      const request: Promise<unknown> =
        effect.signIn.kind === "key"
          ? serverSDK.api.integration.connect.key({ integrationID, location, key: effect.value, answer: effect.answer })
          : serverSDK.api.integration.oauth.complete({
              integrationID,
              attemptID: effect.signIn.authorization.attemptID,
              location,
              code: effect.value,
            })

      const fallback = effect.signIn.kind === "code" ? language.t("provider.connect.oauth.code.invalid") : undefined
      void request.then(
        () => result({ type: "submit.succeeded", attempt: effect.attempt }),
        (error) =>
          result({
            type: "submit.failed",
            attempt: effect.attempt,
            error: formatServerError(error, language.t, fallback),
          }),
      )

      return
    }

    if (effect.type === "paste") {
      void serverSDK.api.integration.oauth
        .complete({ integrationID, attemptID: effect.signIn.authorization.attemptID, location, code: effect.value })
        .then(
          () => result({ type: "paste.accepted", attempt: effect.attempt }),
          (error) =>
            result({ type: "paste.rejected", attempt: effect.attempt, error: formatServerError(error, language.t) }),
        )

      return
    }

    if (effect.type === "sync") return void sync()

    if (effect.type === "complete") return

    void refresh(effect, integrationID, result)
  }

  const start = (
    effect: Extract<ProviderConnectEffect, { type: "start" }>,
    integrationID: string,
    result: (event: ProviderConnectEvent) => void,
  ) => {
    const failed = (error: string) => result({ type: "start.failed", attempt: effect.attempt, error })

    if (effect.method.type === "command") {
      void serverSDK.api.integration.command.connect({ integrationID, methodID: effect.method.id, location }).then(
        (response) => result({ type: "command.started", attempt: effect.attempt, command: response.data }),
        (error) => failed(formatServerError(error, language.t)),
      )

      return
    }

    const input = { integrationID, methodID: effect.method.id, answer: effect.answer, location }

    if (effect.method.type === "external") {
      void serverSDK.api.integration.connect.external(input).then(
        () => result({ type: "external.saved", attempt: effect.attempt }),
        (error) => failed(formatServerError(error, language.t)),
      )

      return
    }

    void serverSDK.api.integration.oauth.connect(input).then(
      (response) => result({ type: "oauth.started", attempt: effect.attempt, authorization: response.data }),
      (error) => failed(formatServerError(error, language.t)),
    )
  }

  const poll = (
    effect: Extract<ProviderConnectEffect, { type: "poll" }>,
    integrationID: string,
    result: (event: ProviderConnectEvent) => void,
  ) => {
    const polled = (outcome: Extract<ProviderConnectEvent, { type: "polled" }>["outcome"]) =>
      result({ type: "polled", attempt: effect.attempt, outcome })

    if (effect.signIn.kind === "command") {
      void serverSDK.api.integration.command
        .status({ integrationID, attemptID: effect.signIn.command.attemptID, location })
        .then(
          (response) => {
            const status = response.data

            if (status.status === "pending") return polled({ status: "pending", output: status.message ?? "" })

            if (status.status === "complete") return polled({ status: "complete" })

            polled({
              status: "failed",
              error: status.status === "failed" ? status.message : language.t("provider.connect.command.expired"),
            })
          },
          (error) => polled({ status: "failed", error: formatServerError(error, language.t) }),
        )

      return
    }

    void serverSDK.api.integration.oauth
      .status({ integrationID, attemptID: effect.signIn.authorization.attemptID, location })
      .then(
        (response) => {
          const status = response.data

          if (status.status === "pending") return polled({ status: "pending" })

          if (status.status === "complete") return polled({ status: "complete" })

          if (status.status === "expired")
            return polled({ status: "failed", error: language.t("provider.connect.oauth.expired") })

          polled({ status: "failed", error: status.message })
        },
        (error) => polled({ status: "unreachable", error: formatServerError(error, language.t) }),
      )
  }

  const sync = () => {
    data.location.integration.invalidate(location)
    data.location.provider.invalidate(location)
    data.location.model.invalidate(location)

    return Promise.all([
      data.location.integration.sync(location),
      data.location.provider.sync(location),
      data.location.model.sync(location),
    ])
      .then(() => true)
      .catch(() => false)
  }

  const refresh = async (
    effect: Extract<ProviderConnectEffect, { type: "refresh" }>,
    integrationID: string,
    result: (event: ProviderConnectEvent, hasModels?: boolean) => void,
  ) => {
    await sync()

    result({ type: "refresh.succeeded", attempt: effect.attempt }, connectionModels().length > 0)
  }

  const initial = untrack(options.selected)

  if (initial) dispatch({ type: "provider.selected", provider: initial })

  createEffect(
    on(
      options.selected,
      (selected) => {
        if (selected === untrack(provider)) return

        if (!selected) return dispatch({ type: "provider.cleared" })
        dispatch({ type: "provider.selected", provider: selected })
      },
      { defer: true },
    ),
  )

  onCleanup(() => dispatch({ type: "disposed" }))

  return {
    view,
    dispatch,
    providerName,
    connectionModels,
    connectionGroups,
    select: (id: string) => dispatch({ type: "provider.selected", provider: id }),
    input: (event: ProviderConnectEvent) => dispatch({ type: "connect.input", event }),
    navigate: (target: "picker" | "methods") => dispatch({ type: "navigate", target }),
  }
}
