import { createSignal, onCleanup, type Accessor } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { showToast } from "@/shell/notifications/toast"
import type { ReadAloudSource } from "@opencode/session-ui/context"

/**
 * Plays assistant text through the configured speech model. One playback at a time: starting a new one
 * releases the previous object URL, so switching messages cannot leave an old answer running.
 */
export function useReadAloud(directory: () => string): ReadAloudSource {
  const sdk = useServerSDK()
  const language = useLanguage()
  const [playing, setPlaying] = createSignal(false)
  let audio: HTMLAudioElement | undefined
  let url: string | undefined

  function release() {
    audio?.pause()
    audio = undefined
    if (url) URL.revokeObjectURL(url)
    url = undefined
    setPlaying(false)
  }

  onCleanup(release)

  async function speak(text: string) {
    release()
    try {
      const catalog = await sdk.api.model.list({ location: { directory: directory() }, types: ["speech"] })
      const model = catalog.data.find((item) => item.enabled)
      if (!model) throw new Error(language.t("halo.voice.noSpeechModel"))
      const result = await sdk.api.experimental.generate.speech({
        model: { providerID: model.providerID, id: model.id },
        text,
      })
      const bytes = decodeBase64Bytes(result.audio.data)
      url = URL.createObjectURL(new Blob([bytes], { type: result.audio.mime }))
      audio = new Audio(url)
      audio.onended = release
      audio.onerror = release
      setPlaying(true)
      await audio.play()
    } catch (error) {
      release()
      showToast(language.t("halo.voice.speechFailed", { message: errorMessage(error) }))
    }
  }

  return { playing: playing as Accessor<boolean>, speak, stop: release }
}

function decodeBase64Bytes(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/")
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0))
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
