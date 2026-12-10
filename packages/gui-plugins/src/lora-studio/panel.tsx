import { createMemo, createSignal, For, Show } from "solid-js"
import { createKeyed, usePlugin, type MountedSession } from "@opencode/plugin/gui"
import { LoraStudio } from "@opencode/schema/lora-studio"
import { Select } from "@opencode/ui/select"
import { TextInput } from "@opencode/ui/text-input"
import { Checkbox } from "@opencode/ui/checkbox"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { Loader } from "@opencode/ui/loader"
import { RATIOS, createStudio, ratioLabel, type HeldPrompts, type HeldRefs } from "./model"
import type definition from "./index"

/**
 * The studio panel: pick a model and its LoRAs, describe the image, pick the frame, generate. The
 * prompt is held by the model only and goes to the generator host alone; nothing here writes it
 * anywhere else. Trigger words never appear — the host prepends them to the command line itself.
 */
export default function StudioPanel(props: { session: MountedSession; held: HeldPrompts; heldRefs: HeldRefs }) {
  const ctx = usePlugin<typeof definition>()
  const studio = createStudio(ctx, () => props.session, props.held, props.heldRefs)

  // The first open asks the host what it has; a session switch reloads for that server.
  createKeyed(
    () => props.session.id,
    () => void studio.refresh(),
  )

  const running = createMemo(() => {
    const job = studio.job()

    return !!job && (job.state === "queued" || job.state === "running")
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
      name: lora.file.replace(/\.(safetensors|gguf)$/i, ""),
      ...(studio.loras()[lora.file] ?? { enabled: true, weight: lora.weight }),
    })),
  )

  const weight = (file: string, value: string) => {
    const parsed = Number(value)

    if (!Number.isFinite(parsed)) return
    studio.setLoras({ ...studio.loras(), [file]: { enabled: true, weight: parsed } })
  }

  // The drop zone lights up while a file hovers over it. The app's composer owns document-level
  // drop handlers that would file any dropped picture as a chat attachment, so every drag event
  // the zone accepts stops here instead of bubbling up.
  const [dragOver, setDragOver] = createSignal(false)
  const dragAccepted = (event: DragEvent) => {
    if (!studio.canSee()) return false
    event.preventDefault()
    event.stopPropagation()

    return true
  }

  const canSeePreset = (preset: LoraStudio.Preset) => (preset.refModes ?? []).length > 0

  /** One dropdown row: an eye marks the models that take a picture in, trigger included. */
  const pickRow = (preset: LoraStudio.Preset) => (
    <span data-slot="pick" title={canSeePreset(preset) ? ctx.t("hint.seesImages") : undefined}>
      <Show when={canSeePreset(preset)}>
        <svg data-slot="eye" viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden="true">
          <path
            d="M1.2 8S3.7 3.8 8 3.8 14.8 8 14.8 8 12.3 12.2 8 12.2 1.2 8 1.2 8Z"
            stroke="currentColor"
            stroke-width="1.2"
          />
          <circle cx="8" cy="8" r="1.9" fill="currentColor" />
        </svg>
      </Show>
      {preset.label}
    </span>
  )

  return (
    <div data-component="lora-studio-panel">
      <Show when={studio.presetsError()}>
        {(error) => (
          <div data-slot="notice" data-tone="down">
            {ctx.t("status.presetsFailed", { error: error() })}
          </div>
        )}
      </Show>

      <div data-slot="section">
        <span data-slot="section-label">{ctx.t("label.model")}</span>
        <Select
          class="w-full"
          aria-label={ctx.t("label.model")}
          options={studio.presets().slice()}
          current={studio.current()}
          value={(preset) => preset.name}
          label={(preset) => preset.label}
          groupBy={(preset) => preset.group ?? ""}
          valueContent={pickRow}
          children={pickRow}
          onSelect={(preset) => preset && studio.choose(preset.name)}
        />
        <Show when={studio.current()}>
          {(preset) => (
            <div data-slot="hint">
              <Show when={preset().verifiedTensors}>
                {(tensors) => <span>{ctx.t("hint.tensors", { tensors: tensors() })}</span>}
              </Show>
              <Show when={preset().loraApplyMode}>
                {(mode) => <span> · {ctx.t("hint.applyMode", { mode: mode() })}</span>}
              </Show>
            </div>
          )}
        </Show>
      </div>

      <Show when={loraRows().length}>
        <div data-slot="section">
          <span data-slot="section-label">{ctx.t("label.loras")}</span>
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
                <span data-slot="lora-file" title={row.file}>
                  {row.name}
                </span>
                <TextInput
                  class="!w-14"
                  appearance="small"
                  surface="layer-1"
                  numeric
                  value={String(row.weight)}
                  aria-label={`${ctx.t("label.weight")} ${row.name}`}
                  onInput={(event) => weight(row.file, event.currentTarget.value)}
                />
              </label>
            )}
          </For>
        </div>
      </Show>

      <div data-slot="section">
        <span data-slot="section-label">{ctx.t("label.prompt")}</span>
        <div data-slot="prompt-row">
          <TextInput
            class="w-full"
            appearance="large"
            surface="layer-1"
            placeholder={ctx.t("prompt.placeholder")}
            value={studio.prompt()}
            aria-label={ctx.t("label.prompt")}
            autocomplete="off"
            spellcheck={false}
            data-masked={studio.mask() ? "" : undefined}
            onInput={(event) => {
              studio.noteTyped()
              studio.setPrompt(event.currentTarget.value)
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                void studio.generate()
              } else if (event.key === "ArrowUp" && !event.shiftKey) {
                event.preventDefault()
                studio.recallOlder()
              } else if (event.key === "ArrowDown" && !event.shiftKey) {
                event.preventDefault()
                studio.recallNewer()
              }
            }}
          />
        </div>
        <Checkbox
          appearance="compact"
          checked={studio.showInChat()}
          onChange={(checked) => studio.setShowInChat(checked)}
        >
          {ctx.t("toggle.chat")}
        </Checkbox>
      </div>

      <div data-slot="section">
        <span data-slot="section-label">{ctx.t("label.reference")}</span>
        <Show
          when={studio.refImage()}
          fallback={
            <label
              data-slot="ref-drop"
              data-disabled={!studio.canSee() || undefined}
              data-dragover={dragOver() ? "" : undefined}
              onDragEnter={(event) => dragAccepted(event)}
              onDragOver={(event) => {
                if (!dragAccepted(event)) return
                if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(event) => {
                if (!dragAccepted(event)) return
                setDragOver(false)
                studio.loadReference(event.dataTransfer?.files?.[0])
              }}
            >
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                data-slot="ref-input"
                aria-label={ctx.t("label.reference")}
                disabled={!studio.canSee()}
                onChange={(event) => {
                  studio.loadReference(event.currentTarget.files?.[0])
                  event.currentTarget.value = ""
                }}
              />
              <Icon name="photo" size="small" />
              <span>{studio.canSee() ? ctx.t("action.loadImage") : ctx.t("hint.cannotSee")}</span>
            </label>
          }
        >
          {(ref) => (
            <div data-slot="ref-preview">
              <img src={ref().dataUrl} alt={ref().name} />
              <div data-slot="ref-meta">
                <span data-slot="ref-name" title={ref().name}>
                  {ref().name}
                </span>
                <button
                  type="button"
                  data-slot="ref-remove"
                  aria-label={ctx.t("action.removeImage")}
                  title={ctx.t("action.removeImage")}
                  onClick={studio.clearReference}
                >
                  <Icon name="close" size="small" />
                </button>
              </div>
            </div>
          )}
        </Show>
        <Show when={studio.refError()}>
          {(error) => <div data-slot="notice">{error()}</div>}
        </Show>
      </div>

      <div data-slot="section">
        <span data-slot="section-label">{ctx.t("label.frame")}</span>
        <div data-slot="ratios" role="group" aria-label={ctx.t("label.ratio")}>
          <For each={RATIOS}>
            {(aspect) => (
              <button
                type="button"
                data-slot="ratio"
                data-active={studio.ratio() === aspect.id ? "" : undefined}
                aria-pressed={studio.ratio() === aspect.id}
                onClick={() => studio.setRatio(aspect.id)}
              >
                {ratioLabel(aspect, studio.portrait())}
              </button>
            )}
          </For>
        </div>
        <div data-slot="edges" role="group" aria-label={ctx.t("label.resolution")}>
          <For each={studio.longEdges()}>
            {(edge) => (
              <button
                type="button"
                data-slot="ratio"
                data-active={studio.longEdge() === edge ? "" : undefined}
                aria-pressed={studio.longEdge() === edge}
                onClick={() => studio.setLongEdge(edge)}
              >
                {edge}
              </button>
            )}
          </For>
        </div>
        <div data-slot="views">
          <div data-slot="view-chips" role="group" aria-label={ctx.t("label.view")}>
            <button
              type="button"
              data-slot="ratio"
              data-active={!studio.portrait() ? "" : undefined}
              aria-pressed={!studio.portrait()}
              onClick={() => studio.setPortrait(false)}
            >
              {ctx.t("action.landscape")}
            </button>
            <button
              type="button"
              data-slot="ratio"
              data-active={studio.portrait() ? "" : undefined}
              aria-pressed={studio.portrait()}
              onClick={() => studio.setPortrait(true)}
            >
              {ctx.t("action.portrait")}
            </button>
          </div>
          <span data-slot="size-readout">
            {studio.frameSize().width} × {studio.frameSize().height} px
          </span>
        </div>
      </div>

      <div data-slot="section">
        <span data-slot="section-label">{ctx.t("label.details")}</span>
        <div data-slot="fields">
          <label data-slot="field">
            <span>{ctx.t("label.steps")}</span>
            <TextInput
              class="w-full"
              appearance="small"
              numeric
              value={String(studio.steps())}
              onInput={(event) => {
                const value = Number(event.currentTarget.value)

                if (Number.isFinite(value) && value > 0) studio.setSteps(value)
              }}
            />
          </label>
          <label data-slot="field">
            <span>{ctx.t("label.cfg")}</span>
            <TextInput
              class="w-full"
              appearance="small"
              value={studio.cfg()}
              onInput={(event) => studio.setCfg(event.currentTarget.value)}
            />
          </label>
          <label data-slot="field">
            <span>{ctx.t("label.seed")}</span>
            <TextInput
              class="w-full"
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
          <div data-slot="field">
            <span>{ctx.t("label.format")}</span>
            <div data-slot="format-chips" role="group" aria-label={ctx.t("label.format")}>
              <For each={["png", "jpg", "webp"]}>
                {(kind) => (
                  <button
                    type="button"
                    data-slot="ratio"
                    data-active={studio.format() === kind ? "" : undefined}
                    aria-pressed={studio.format() === kind}
                    onClick={() => studio.setFormat(kind)}
                  >
                    {kind}
                  </button>
                )}
              </For>
            </div>
          </div>
        </div>
      </div>

      <div data-slot="actions">
        <Button
          class="grow"
          disabled={!studio.prompt().trim() || running() || !studio.current()}
          onClick={() => void studio.generate()}
        >
          <Show when={running()} fallback={ctx.t("action.generate")}>
            <Loader width={14} height={14} />
            {ctx.t("action.generate")}
          </Show>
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
