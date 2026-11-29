import { useI18n } from "@opencode/ui/context/i18n"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Tooltip } from "@opencode/ui/tooltip"
import { createMemo, onMount, Show } from "solid-js"
import { useData } from "../context"

/**
 * The audio a call spoke to the user, as a control that replays it. A call's metadata carries the bytes, so the
 * transcript stays small and the model never sees its own audio. Playback is tried once on arrival: a client that
 * needs a gesture first keeps the button, so one tap is enough there.
 */
export function ToolResultAudio(props: { metadata: Record<string, unknown> }) {
  const data = useData()
  const i18n = useI18n()

  const clip = createMemo(() => {
    const speech = props.metadata.speech
    const mime = props.metadata.speechMime
    if (typeof speech !== "string" || typeof mime !== "string") return undefined
    return { data: speech, mime }
  })

  onMount(() => {
    const audio = clip()
    if (audio) data.readAloud?.playData(audio.data, audio.mime, true)
  })

  return (
    <Show when={clip() && data.readAloud}>
      {(voice) => (
        <div data-component="tool-result-audio">
          <Tooltip
            appearance="compact"
            value={voice().playing() ? i18n.t("halo.voice.stopReading") : i18n.t("halo.voice.readAloud")}
            placement="top"
            gutter={4}
          >
            <IconButton
              icon={<Icon name={voice().playing() ? "outline-wave-audio" : "outline-audio"} />}
              size="small"
              variant="ghost-muted"
              onMouseDown={(event: MouseEvent) => event.preventDefault()}
              onClick={() => {
                const audio = clip()
                if (!audio) return
                if (voice().playing()) return voice().stop()
                voice().playData(audio.data, audio.mime)
              }}
              aria-label={voice().playing() ? i18n.t("halo.voice.stopReading") : i18n.t("halo.voice.readAloud")}
            />
          </Tooltip>
        </div>
      )}
    </Show>
  )
}
