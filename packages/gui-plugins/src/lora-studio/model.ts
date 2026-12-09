import { createSignal, onCleanup } from "solid-js"
import type { MountedSession, SetupContext } from "@opencode/plugin/gui"
import { LoraStudio } from "@opencode/schema/lora-studio"
import type { UiPrefs } from "./index"
import type definition from "./index"

/**
 * The panel's state and its only route to the generator host. The prompt lives here and nowhere
 * else: not in the plugin store, not in the URL, and never sent anywhere except the host's
 * `/generate`.
 */

/**
 * Prompt text held between panel opens, owned by the setup closure: `clearOnClose` decides whether
 * a close keeps it. It is memory only — never a store, never a file.
 */
export type HeldPrompts = Map<string, string>

export interface LoraChoice {
  enabled: boolean
  weight: number
}

export function createStudio(ctx: SetupContext<typeof definition>, session: () => MountedSession, held: HeldPrompts) {
  const rpc = () => session().server.client.rpc(LoraStudio.Definition)
  const location = () => ({ location: { directory: session().directory } })
  const stored = ctx.stores.ui

  const [health, setHealth] = createSignal<LoraStudio.Health>()
  const [presets, setPresets] = createSignal<readonly LoraStudio.Preset[]>([])
  const [settings, setSettings] = createSignal<LoraStudio.Settings>()
  const [job, setJob] = createSignal<LoraStudio.Job>()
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
  const [prompt, setPrompt] = createSignal(held.get(session().key) ?? "")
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
  const applyDefaults = (next: LoraStudio.Settings) => {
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
    if (settings()?.ui.clearOnClose === false) held.set(session().key, prompt())
    else held.delete(session().key)
  })

  /** A setter that stores too, so one control write updates both its signal and the plugin store. */
  const keep =
    <K extends keyof UiPrefs>(set: (value: UiPrefs[K]) => void, field: K) =>
    (value: UiPrefs[K]) => {
      set(value)
      // SAFETY: `field` is the same key the setter was built with, so this one pair always fits.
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
