import { createSignal, onCleanup } from "solid-js"
import type { MountedSession, Plugin } from "@opencode/plugin/gui"
import { SdLora } from "@opencode/schema/sd-lora"
import type { UiPrefs } from "./index"
import type definition from "./index"

/**
 * The panel's state and its only route to the generator host. The prompt lives here and nowhere
 * else: not in the plugin store, not in the URL, and never sent anywhere except the host's
 * `/generate`.
 */

/** Survives a panel close within the window; `clearOnClose` decides whether it survives at all. */
let heldPrompt = ""

export interface LoraChoice {
  enabled: boolean
  weight: number
}

export function createStudio(ctx: Plugin.SetupContext<typeof definition>, session: () => MountedSession) {
  const rpc = () => session().server.client.rpc(SdLora.Definition)
  const location = () => ({ location: { directory: session().directory } })
  const stored = ctx.stores.ui

  const [health, setHealth] = createSignal<SdLora.Health>()
  const [presets, setPresets] = createSignal<SdLora.Preset[]>([])
  const [settings, setSettings] = createSignal<SdLora.Settings>()
  const [job, setJob] = createSignal<SdLora.Job>()
  const [busy, setBusy] = createSignal(false)
  const [loading, setLoading] = createSignal(false)

  const [preset, setPreset] = createSignal(stored.value.preset)
  const [width, setWidth] = createSignal(stored.value.width)
  const [height, setHeight] = createSignal(stored.value.height)
  const [format, setFormat] = createSignal(stored.value.format)
  const [steps, setSteps] = createSignal(stored.value.steps)
  const [cfg, setCfg] = createSignal(stored.value.cfg)
  const [seed, setSeed] = createSignal(stored.value.seed)
  const [mask, setMask] = createSignal(stored.value.mask)
  const [showInChat, setShowInChat] = createSignal(stored.value.showInChat)
  const [prompt, setPrompt] = createSignal(heldPrompt)
  const [loras, setLoras] = createSignal<Record<string, LoraChoice>>({})

  const remember = (patch: Partial<UiPrefs>) =>
    stored.update((draft) => {
      Object.assign(draft, patch)
    })

  const current = () => presets().find((item) => item.name === preset())

  /** Choosing a preset takes its LoRAs and the numbers it was verified with. */
  const choose = (name: string) => {
    const next = presets().find((item) => item.name === name)
    if (!next) return
    setPreset(name)
    setWidth(next.width)
    setHeight(next.height)
    setSteps(next.steps)
    setCfg(next.cfgScale)
    setLoras(Object.fromEntries(next.loras.map((lora) => [lora.file, { enabled: true, weight: lora.weight }])))
    remember({ preset: name, width: next.width, height: next.height, steps: next.steps, cfg: next.cfgScale })
  }

  /** The host's shared defaults win over what this panel last remembered. */
  const applyDefaults = (next: SdLora.Settings) => {
    setFormat(next.server.format)
    setSeed(next.server.seed)
    setShowInChat(next.ui.showInChatByDefault)
    setMask(next.ui.maskByDefault)
    if (!presets().some((item) => item.name === preset())) choose(next.server.preset)
  }

  const refresh = async () => {
    setLoading(true)
    try {
      const client = rpc()
      const [host, catalog, config] = await Promise.all([
        client.health({}, location()),
        client.presets({}, location()),
        client.settings({}, location()),
      ])
      setHealth(host)
      setSettings(config)
      if (catalog.ok) {
        setPresets(catalog.presets)
        if (!catalog.presets.some((item) => item.name === preset())) choose(catalog.presets[0]?.name ?? "")
      }
      applyDefaults(config)
    } finally {
      setLoading(false)
    }
  }

  const generate = async () => {
    const text = prompt().trim()
    if (!text || busy()) return
    setBusy(true)
    try {
      const selected = Object.entries(loras())
        .filter(([, choice]) => choice.enabled)
        .map(([file, choice]) => ({ file, weight: choice.weight, trigger: null }))
      const next = await rpc().generate(
        {
          sessionID: session().id,
          preset: preset(),
          prompt: text,
          loras: selected,
          width: width(),
          height: height(),
          steps: steps(),
          cfg: cfg(),
          seed: seed(),
          format: format(),
          showInChat: showInChat(),
          directory: session().directory,
        },
        location(),
      )
      setJob(next)
      remember({
        preset: preset(),
        width: width(),
        height: height(),
        format: format(),
        steps: steps(),
        cfg: cfg(),
        seed: seed(),
        mask: mask(),
        showInChat: showInChat(),
      })
    } finally {
      setBusy(false)
    }
  }

  const cancel = () => {
    const current = job()
    if (!current) return

    void rpc()
      .cancel({ id: current.id }, location())
      .catch(() => undefined)
  }

  const stop = rpc().events.on("progress", (event) => {
    const next = event.data.job
    if (next.sessionID !== session().id) return
    // A run started elsewhere is only adopted while it is still queued.
    if (!job() || job()?.id !== next.id) {
      if (next.state === "queued") setJob(next)
      return
    }
    setJob(next)
  })
  onCleanup(stop)

  onCleanup(() => {
    heldPrompt = settings()?.ui.clearOnClose === false ? prompt() : ""
  })

  const keep =
    <T,>(set: (value: T) => void, field: keyof UiPrefs) =>
    (value: T) => {
      set(value)
      remember({ [field]: value } as Partial<UiPrefs>)
    }

  return {
    health,
    presets,
    settings,
    job,
    busy,
    loading,
    current,
    preset,
    choose,
    loras,
    setLoras,
    width,
    setWidth: keep(setWidth, "width"),
    height,
    setHeight: keep(setHeight, "height"),
    format,
    setFormat: keep(setFormat, "format"),
    steps,
    setSteps: keep(setSteps, "steps"),
    cfg,
    setCfg: keep(setCfg, "cfg"),
    seed,
    setSeed: keep(setSeed, "seed"),
    mask,
    setMask: keep(setMask, "mask"),
    showInChat,
    setShowInChat: keep(setShowInChat, "showInChat"),
    prompt,
    setPrompt,
    refresh,
    generate,
    cancel,
  }
}

export type Studio = ReturnType<typeof createStudio>
