import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Tooltip } from "@opencode/ui/tooltip"
import { createEffect, on, onCleanup } from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { showToast } from "@/shell/notifications/toast"
import { INITIAL, transition, view, type Effect, type Event } from "./machine"
import { startRecording } from "./record"

/**
 * Push-to-talk composer control. Transcription is one stateless request to the configured speech model;
 * the fork's upstream voice-calls feature needs a WebRTC realtime backend Halogen does not offer.
 */
export function HaloMic(props: {
  directory: string
  disabled?: boolean
  onText: (text: string) => void
}) {
  const sdk = useServerSDK()
  const language = useLanguage()
  const [machine, setMachine] = createStore({ value: INITIAL })

  const send = (event: Event) => {
    const current = machine.value
    const next = transition(current, event)
    if (next.state === current) return
    setMachine("value", next.state)
    for (const effect of next.effects) void run(effect)
  }

  async function run(effect: Effect) {
    if (effect.type === "start.recording") {
      try {
        send({ type: "started", recording: await startRecording() })
      } catch (error) {
        send({ type: "failed.start", key: "halo.voice.microphoneUnavailable", message: message(error) })
      }
      return
    }
    try {
      const audio = await effect.recording.stop()
      const catalog = await sdk.api.model.list({
        location: { directory: props.directory },
        types: ["transcription"],
      })
      const model = catalog.data.find((item) => item.enabled)
      if (!model) throw new Error(language.t("halo.voice.noTranscriptionModel"))
      const result = await sdk.api.experimental.generate.transcription({
        model: { providerID: model.providerID, id: model.id },
        audio,
      })
      if (machine.value.type !== "transcribing") return
      props.onText(result.text)
      send({ type: "transcribed" })
    } catch (error) {
      send({ type: "failed.transcription", key: "halo.voice.transcriptionFailed", message: message(error) })
    }
  }

  createEffect(
    on(
      () => machine.value,
      (state, previous) => {
        if (state.type !== "error" || previous?.type === "error") return
        showToast(language.t(state.key, { message: state.message }))
      },
    ),
  )

  onCleanup(() => {
    const current = machine.value
    send({ type: "disposed" })
    if (current.type === "recording") void current.recording.stop().catch(() => undefined)
  })

  const toggle = () => {
    const state = machine.value
    if (state.type === "recording") send({ type: "stop" })
    if (state.type === "idle" || state.type === "error") send({ type: "start" })
  }

  const state = () => view(machine.value)
  return (
    <Tooltip value={language.t(state().label)} placement="top">
      <IconButton
        type="button"
        icon={<Icon name={state().icon} />}
        variant="ghost-muted"
        size="large"
        aria-label={language.t(state().label)}
        disabled={props.disabled || state().busy}
        onClick={toggle}
      />
    </Tooltip>
  )
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
