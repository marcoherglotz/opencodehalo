import { createMemo, createSignal, onCleanup } from "solid-js"
import type { MountedSession, SetupContext } from "@opencode/plugin/gui"
import { LoraStudio } from "@opencode/schema/lora-studio"
import type { UiPrefs } from "./index"
import type definition from "./index"

/**
 * The panel's state and its only route to the generator host. The live prompt lives here and
 * nowhere else: not in the plugin store, not in the URL, and never sent anywhere except the host's
 * `/generate`. The one stored prompt data is the history of prompts that were generated — kept on
 * purpose so the field recalls them like a CLI history.
 */

/** How many generated prompts the recall history keeps; a repeat moves to the top instead of doubling. */
export const HISTORY_LIMIT = 50

/**
 * Prompt text held between panel opens, owned by the setup closure: `clearOnClose` decides whether
 * a close keeps it. It is memory only — never a store, never a file.
 */
export type HeldPrompts = Map<string, string>

/**
 * A reference picture held between panel opens: the encoded image plus the host id it was
 * uploaded under, so repeated generations do not upload the same bytes again.
 */
export interface HeldReference {
  dataUrl: string
  name: string
  ext: "png" | "jpg" | "webp"
  id?: string
}

export type HeldRefs = Map<string, HeldReference>

/** Decoded ceiling for one reference picture; the host enforces its own on upload. */
export const REF_MAX_BYTES = 16_000_000

export interface LoraChoice {
  enabled: boolean
  weight: number
}

/** A frame shape in its canonical landscape form: the long edge first. */
export interface Ratio {
  id: string
  w: number
  h: number
}

/** The shapes the panel offers; every one of them survives the 8-pixel grid at 1536 on the long edge. */
export const RATIOS: readonly Ratio[] = [
  { id: "1:1", w: 1, h: 1 },
  { id: "5:4", w: 5, h: 4 },
  { id: "4:3", w: 4, h: 3 },
  { id: "3:2", w: 3, h: 2 },
  { id: "16:9", w: 16, h: 9 },
  { id: "21:9", w: 21, h: 9 },
]

/** Fallback long edges when the host does not publish its own list. */
export const LONG_EDGES = [512, 768, 1024, 1280, 1536] as const

/** Both edges of a shape, landscape or portrait, rounded onto the sd.cpp 8-pixel grid. */
export function frame(ratio: Ratio, longEdge: number, portrait: boolean): { width: number; height: number } {
  const shortEdge = Math.max(64, Math.round((longEdge * ratio.h) / ratio.w / 8) * 8)
  const edge = Math.round(longEdge / 8) * 8

  return portrait ? { width: shortEdge, height: edge } : { width: edge, height: shortEdge }
}

/** A remembered pixel size decoded back into a shape and an orientation. */
export interface FrameChoice {
  ratio: Ratio
  portrait: boolean
}

/** The offered shape and orientation closest to a stored width/height pair, so remembered numbers come back as a shape. */
export function nearestRatio(width: number, height: number): FrameChoice {
  const portrait = height > width
  const value = Math.log(Math.max(width, height) / Math.min(width, height))

  const best = RATIOS.reduce(
    (closest, ratio) =>
      Math.abs(Math.log(ratio.w / ratio.h) - value) < Math.abs(Math.log(closest.w / closest.h) - value)
        ? ratio
        : closest,
    RATIOS[0]!,
  )

  return { ratio: best, portrait }
}

/** The label a shape carries: flipped to "3:4" once the frame stands upright. */
export function ratioLabel(ratio: Ratio, portrait: boolean): string {
  if (ratio.w === ratio.h) return ratio.id

  return portrait ? `${ratio.h}:${ratio.w}` : `${ratio.w}:${ratio.h}`
}

export function createStudio(
  ctx: SetupContext<typeof definition>,
  session: () => MountedSession,
  held: HeldPrompts,
  heldRefs: HeldRefs,
) {
  const rpc = () => session().server.client.rpc(LoraStudio.Definition)
  const location = () => ({ location: { directory: session().directory } })
  const stored = ctx.stores.ui

  const [health, setHealth] = createSignal<LoraStudio.Health>()
  const [presets, setPresets] = createSignal<readonly LoraStudio.Preset[]>([])
  const [presetsError, setPresetsError] = createSignal<string>()
  const [settings, setSettings] = createSignal<LoraStudio.Settings>()
  const [job, setJob] = createSignal<LoraStudio.Job>()
  const [busy, setBusy] = createSignal(false)
  const [loading, setLoading] = createSignal(false)

  const [preset, setPreset] = createSignal(stored.value.preset)
  const [ratio, setRatio] = createSignal(stored.value.ratio)
  const [longEdge, setLongEdge] = createSignal(stored.value.longEdge)
  const [portrait, setPortrait] = createSignal(stored.value.portrait)
  const [format, setFormat] = createSignal(stored.value.format)
  const [steps, setSteps] = createSignal(stored.value.steps)
  const [cfg, setCfg] = createSignal(stored.value.cfg)
  const [seed, setSeed] = createSignal(stored.value.seed)
  const [mask, setMask] = createSignal(stored.value.mask)
  const [showInChat, setShowInChat] = createSignal(stored.value.showInChat)
  const [prompt, setPrompt] = createSignal(held.get(session().key) ?? "")
  const [loras, setLoras] = createSignal<Record<string, LoraChoice>>({})
  const [refImage, setRefImage] = createSignal<HeldReference | undefined>(heldRefs.get(session().key))
  const [refError, setRefError] = createSignal<string>()

  /** Where the arrow-key recall stands: -1 is the live draft, 0 the newest history entry. */
  const [recallAt, setRecallAt] = createSignal(-1)
  let recallDraft = ""

  const remember = (patch: Partial<UiPrefs>) =>
    stored.update((draft) => {
      Object.assign(draft, patch)
    })

  const current = () => presets().find((item) => item.name === preset())

  /** Whether the chosen model can take a picture in; without a mode the file dialog stays inert. */
  const canSee = createMemo(() => (current()?.refModes ?? []).length > 0)

  /** The frame the panel will send: the shape at the chosen long edge, standing or lying. */
  const frameSize = createMemo(() =>
    frame(
      RATIOS.find((item) => item.id === ratio()) ?? RATIOS[0]!,
      longEdge(),
      portrait(),
    ),
  )

  /** The long edges the host verified its presets at; its list wins over the panel's fallback. */
  const longEdges = createMemo(() => {
    const sizes = settings()?.server.sizes

    return sizes && sizes.length ? sizes.slice() : LONG_EDGES.slice()
  })

  /** Choosing a preset takes its LoRAs and the numbers it was verified with. */
  const choose = (name: string) => {
    const next = presets().find((item) => item.name === name)

    if (!next) return
    const presetFrame = nearestRatio(next.width, next.height)

    setPreset(name)
    setRatio(presetFrame.ratio.id)
    setPortrait(presetFrame.portrait)
    setLongEdge(Math.max(next.width, next.height))
    setSteps(next.steps)
    setCfg(next.cfgScale)
    setLoras(Object.fromEntries(next.loras.map((lora) => [lora.file, { enabled: true, weight: lora.weight }])))
    remember({
      preset: name,
      ratio: presetFrame.ratio.id,
      portrait: presetFrame.portrait,
      longEdge: Math.max(next.width, next.height),
      width: next.width,
      height: next.height,
      steps: next.steps,
      cfg: next.cfgScale,
    })
  }

  /** The host's shared defaults win over what this panel last remembered. */
  const applyDefaults = (next: LoraStudio.Settings) => {
    setFormat(next.server.format)
    setSeed(next.server.seed)
    setShowInChat(next.ui.showInChatByDefault)
    setMask(next.ui.maskByDefault)

    if (!presets().some((item) => item.name === preset())) choose(next.server.preset)
  }

  /** Every host call on its own: one failing endpoint must not leave the panel stuck on "checking". */
  const refresh = async () => {
    setLoading(true)

    try {
      const client = rpc()

      const [host, catalog, config] = await Promise.allSettled([
        client.health({}, location()),
        client.presets({}, location()),
        client.settings({}, location()),
      ])

      if (host.status === "fulfilled") setHealth(host.value)
      else
        setHealth({
          ok: false,
          reachable: false,
          baseURL: "",
          busy: false,
          queued: 0,
          error: host.reason instanceof Error ? host.reason.message : String(host.reason),
        })

      if (catalog.status === "fulfilled" && catalog.value.ok) {
        setPresetsError(undefined)
        setPresets(catalog.value.presets)

        if (!catalog.value.presets.some((item) => item.name === preset()))
          choose(catalog.value.presets[0]?.name ?? "")
      } else {
        setPresetsError(
          catalog.status === "fulfilled"
            ? (catalog.value.error ?? "")
            : catalog.reason instanceof Error
              ? catalog.reason.message
              : String(catalog.reason),
        )
      }

      if (config.status === "fulfilled") {
        setSettings(config.value)
        applyDefaults(config.value)
      }
    } finally {
      setLoading(false)
    }
  }

  /**
   * A generated prompt enters the recall history at the top: every prompt stands once, a repeat
   * moves up instead of doubling, and the list never grows past HISTORY_LIMIT.
   */
  const rememberPrompt = (text: string) =>
    remember({
      history: [text, ...stored.value.history.filter((item) => item !== text)].slice(0, HISTORY_LIMIT),
    })

  /** ArrowUp: walk toward older prompts; the text being typed waits in `draft` for ArrowDown. */
  const recallOlder = () => {
    const history = stored.value.history

    if (!history.length) return
    if (recallAt() < 0) recallDraft = prompt()
    const next = Math.min(recallAt() + 1, history.length - 1)

    setRecallAt(next)
    setPrompt(history[next]!)
  }

  /** ArrowDown: walk back toward newer prompts; past the newest, the draft comes back. */
  const recallNewer = () => {
    if (recallAt() < 0) return
    if (recallAt() === 0) {
      setRecallAt(-1)
      setPrompt(recallDraft)

      return
    }
    setRecallAt(recallAt() - 1)
    setPrompt(stored.value.history[recallAt() - 1]!)
  }

  /** Any typed edit ends the recall walk, so the next ArrowUp starts from the newest prompt. */
  const noteTyped = () => setRecallAt(-1)

  /**
   * Read a picked or dropped picture into the panel as a data URL. Only a seeing model accepts
   * one; the bytes stay in memory until a generate uploads them to the host.
   */
  const loadReference = (file: File | undefined) => {
    if (!file) return
    if (!canSee()) return
    if (file.size > REF_MAX_BYTES) {
      setRefError(ctx.t("error.referenceTooLarge"))
      return
    }
    const ext = file.type === "image/jpeg" ? "jpg" : file.type === "image/webp" ? "webp" : "png"
    const reader = new FileReader()

    setRefError(undefined)
    reader.onload = () => setRefImage({ dataUrl: String(reader.result ?? ""), name: file.name, ext })
    reader.onerror = () => setRefError(ctx.t("error.referenceRead"))
    reader.readAsDataURL(file)
  }

  const clearReference = () => {
    setRefImage(undefined)
    setRefError(undefined)
  }

  const generate = async () => {
    const text = prompt().trim()

    if (!text || busy()) return
    setBusy(true)
    rememberPrompt(text)
    setRecallAt(-1)

    try {
      const selected = Object.entries(loras())
        .filter(([, choice]) => choice.enabled)
        .map(([file, choice]) => ({ file, weight: choice.weight, trigger: null }))

      // A loaded picture travels to the host once and is then named by its id; a model
      // that cannot see never sends one, whatever the field holds.
      let reference: { id: string } | undefined
      const ref = refImage()
      if (ref && canSee()) {
        try {
          const id =
            ref.id ??
            (await rpc().uploadReference({ data: ref.dataUrl.split(",")[1] ?? "", ext: ref.ext }, location())).id
          setRefImage({ ...ref, id })
          reference = { id }
        } catch (error) {
          setRefError(error instanceof Error ? error.message : String(error))
          return
        }
      }

      const size = frameSize()

      const next = await rpc().generate(
        {
          sessionID: session().id,
          preset: preset(),
          prompt: text,
          loras: selected,
          width: size.width,
          height: size.height,
          steps: steps(),
          cfg: cfg(),
          seed: seed(),
          format: format(),
          showInChat: showInChat(),
          directory: session().directory,
          ...(reference ? { reference } : {}),
        },
        location(),
      )

      setJob(next)
      remember({
        preset: preset(),
        ratio: ratio(),
        longEdge: longEdge(),
        portrait: portrait(),
        width: size.width,
        height: size.height,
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
    // The reference picture follows the same rule as the prompt: kept only while the panel keeps text.
    const ref = refImage()
    if (settings()?.ui.clearOnClose === false && ref) heldRefs.set(session().key, ref)
    else heldRefs.delete(session().key)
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
    presetsError,
    settings,
    job,
    busy,
    loading,
    current,
    preset,
    choose,
    loras,
    setLoras,
    ratio,
    setRatio: keep(setRatio, "ratio"),
    longEdge,
    setLongEdge: keep(setLongEdge, "longEdge"),
    portrait,
    setPortrait: keep(setPortrait, "portrait"),
    frameSize,
    longEdges,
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
    recallOlder,
    recallNewer,
    noteTyped,
    canSee,
    refImage,
    refError,
    loadReference,
    clearReference,
    refresh,
    generate,
    cancel,
  }
}

export type Studio = ReturnType<typeof createStudio>
