import { createMemo, For, Show } from "solid-js"
import { createKeyed, usePlugin, type MountedSession } from "@opencode/plugin/gui"
import { Select } from "@opencode/ui/select"
import { TextInput } from "@opencode/ui/text-input"
import { Checkbox } from "@opencode/ui/checkbox"
import { Button } from "@opencode/ui/button"
import { IconButton } from "@opencode/ui/icon-button"
import { Icon } from "@opencode/ui/icon"
import { Loader } from "@opencode/ui/loader"
import { createStudio, type HeldPrompts } from "./model"
import type definition from "./index"

/**
 * The studio panel: pick a model and its LoRAs, type the prompt, generate. The prompt is held by
 * the model only and goes to the generator host alone; nothing here writes it anywhere else.
 */
export default function StudioPanel(props: { session: MountedSession; held: HeldPrompts }) {
  const ctx = usePlugin<typeof definition>()
  const studio = createStudio(ctx, () => props.session, props.held)

  // The first open asks the host what it has; a session switch reloads for that server.
  createKeyed(
    () => props.session.id,
    () => void studio.refresh(),
  )

  const sizes = createMemo(() => {
    const preset = studio.current()
    const list = preset?.sizes.length ? preset.sizes : [studio.width()]
    const current = `${studio.width()}x${studio.height()}`
    const options = list.map((size) => `${size}x${size}`)

    return options.includes(current) ? options : [current, ...options]
  })

  const size = createMemo(() => `${studio.width()}x${studio.height()}`)

  const running = createMemo(() => {
    const job = studio.job()

    return !!job && (job.state === "queued" || job.state === "running")
  })

  const host = createMemo(() => {
    const health = studio.health()

    if (!health) return { tone: "idle", text: ctx.t("status.checking") }

    if (!health.reachable) return { tone: "down", text: ctx.t("status.offline", { error: health.error ?? "" }) }

    if (!health.ok) return { tone: "down", text: health.error ?? ctx.t("status.offline", { error: "" }) }

    if (health.busy) return { tone: "busy", text: `${health.gpu ?? health.baseURL} · ${ctx.t("status.busy")}` }

    return { tone: "up", text: health.gpu ?? health.baseURL }
  })

  const progress = createMemo(() => {
    const job = studio.job()

    if (!job) return ""

    if (job.state === "queued") return ctx.t("state.queued")

    if (job.state === "running")
      return ctx.t("state.running", {
        step: job.step ?? 0,
        total: job.total ?? 0,
        rate: (job.itPerS ?? 0).toFixed(1),
      })

    if (job.state === "done") return ctx.t("state.done", { file: (job.path ?? "").split("/").pop() ?? "" })

    if (job.state === "cancelled") return ctx.t("state.cancelled")

    return ctx.t("state.error", { error: job.error ?? "" })
  })

  const loraRows = createMemo(() =>
    (studio.current()?.loras ?? []).map((lora) => ({
      file: lora.file,
      trigger: lora.trigger,
      ...(studio.loras()[lora.file] ?? { enabled: true, weight: lora.weight }),
    })),
  )

  const weight = (file: string, value: string) => {
    const parsed = Number(value)

    if (!Number.isFinite(parsed)) return
    studio.setLoras({ ...studio.loras(), [file]: { enabled: true, weight: parsed } })
  }

  return (
    <div data-component="lora-studio-panel">
      <div data-slot="host" data-tone={host().tone}>
        <span data-slot="host-dot" aria-hidden="true" />
        <span data-slot="host-text" title={host().text}>
          {host().text}
        </span>
        <IconButton
          size="small"
          variant="ghost"
          icon="refresh"
          disabled={studio.loading()}
          onClick={() => void studio.refresh()}
          aria-label={ctx.t("action.refresh")}
        />
      </div>

      <div data-slot="row">
        <Select
          class="grow"
          aria-label={ctx.t("label.model")}
          options={studio.presets().slice()}
          current={studio.current()}
          value={(preset) => preset.name}
          label={(preset) => preset.label}
          onSelect={(preset) => preset && studio.choose(preset.name)}
        />
        <Select
          aria-label={ctx.t("label.size")}
          options={sizes()}
          current={size()}
          onSelect={(value) => {
            if (!value) return
            const [w, h] = value.split("x").map(Number)

            if (w && h) (studio.setWidth(w), studio.setHeight(h))
          }}
        />
      </div>

      <Show when={studio.current()}>
        {(preset) => (
          <div data-slot="hint">
            <span>{ctx.t("hint.tensors", { tensors: preset().verifiedTensors })}</span>
            <Show when={preset().loraApplyMode}>
              {(mode) => <span> · {ctx.t("hint.applyMode", { mode: mode() })}</span>}
            </Show>
          </div>
        )}
      </Show>

      <Show when={loraRows().length}>
        <div data-slot="loras">
          <span data-slot="group-label">{ctx.t("label.loras")}</span>
          <For each={loraRows()}>
            {(row) => (
              <label data-slot="lora">
                <Checkbox
                  appearance="compact"
                  hideLabel
                  checked={row.enabled}
                  onChange={(checked) =>
                    studio.setLoras({ ...studio.loras(), [row.file]: { enabled: checked, weight: row.weight } })
                  }
                />
                <span data-slot="lora-file" title={row.trigger ?? row.file}>
                  {row.file}
                </span>
                <TextInput
                  class="!w-14"
                  appearance="small"
                  surface="layer-1"
                  numeric
                  value={String(row.weight)}
                  aria-label={`${ctx.t("label.weight")} ${row.file}`}
                  onInput={(event) => weight(row.file, event.currentTarget.value)}
                />
              </label>
            )}
          </For>
        </div>
      </Show>

      <div data-slot="row">
        <TextInput
          class="grow"
          appearance="small"
          numeric
          type={studio.mask() ? "password" : "text"}
          placeholder={ctx.t("prompt.placeholder")}
          value={studio.prompt()}
          onInput={(event) => studio.setPrompt(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault()
              void studio.generate()
            }
          }}
        />
        <IconButton
          size="small"
          variant="ghost"
          icon={studio.mask() ? "eye" : "eye-off"}
          onClick={() => studio.setMask(!studio.mask())}
          aria-label={ctx.t("toggle.mask")}
        />
      </div>

      <div data-slot="numbers">
        <label data-slot="number">
          <span>{ctx.t("label.steps")}</span>
          <TextInput
            class="!w-16"
            appearance="small"
            numeric
            value={String(studio.steps())}
            onInput={(event) => {
              const value = Number(event.currentTarget.value)

              if (Number.isFinite(value) && value > 0) studio.setSteps(value)
            }}
          />
        </label>
        <label data-slot="number">
          <span>{ctx.t("label.cfg")}</span>
          <TextInput
            class="!w-16"
            appearance="small"
            value={studio.cfg()}
            onInput={(event) => studio.setCfg(event.currentTarget.value)}
          />
        </label>
        <label data-slot="number">
          <span>{ctx.t("label.seed")}</span>
          <TextInput
            class="!w-24"
            appearance="small"
            numeric
            value={String(studio.seed())}
            title={ctx.t("hint.randomSeed")}
            onInput={(event) => {
              const value = Number(event.currentTarget.value)

              if (Number.isFinite(value)) studio.setSeed(value)
            }}
          />
        </label>
        <Select
          aria-label={ctx.t("label.format")}
          options={["png", "jpg", "webp"]}
          current={studio.format()}
          onSelect={(value) => value && studio.setFormat(value)}
        />
      </div>

      <Checkbox
        appearance="compact"
        checked={studio.showInChat()}
        onChange={(checked) => studio.setShowInChat(checked)}
      >
        {ctx.t("toggle.chat")}
      </Checkbox>

      <div data-slot="row">
        <Button
          class="grow"
          size="small"
          disabled={!studio.prompt().trim() || running() || !studio.current()}
          onClick={() => void studio.generate()}
        >
          {ctx.t("action.generate")}
        </Button>
        <Show when={running()}>
          <Button size="small" variant="danger" onClick={studio.cancel}>
            {ctx.t("action.cancel")}
          </Button>
        </Show>
      </div>

      <Show when={studio.job()}>
        <div data-slot="progress" data-state={studio.job()?.state}>
          <Show when={running()}>
            <Loader width={14} height={14} />
          </Show>
          <span data-slot="progress-text" dir="auto">
            {progress()}
          </span>
          <Show when={studio.job()?.loraApplied}>
            {(applied) => (
              <span data-slot="tensors">
                {ctx.t("state.lora", { applied: applied().applied, expected: applied().expected })}
              </span>
            )}
          </Show>
          <Show when={studio.job()?.state === "error"}>
            <Icon name="close" size="small" />
          </Show>
        </div>
      </Show>
    </div>
  )
}
