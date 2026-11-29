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
  // Each playback takes a number; a finished request that is no longer the newest one is dropped.
  let run = 0

  function release() {
    run += 1
    audio?.pause()
    audio = undefined
    if (url) URL.revokeObjectURL(url)
    url = undefined
    setPlaying(false)
  }

  onCleanup(release)

  async function speak(text: string) {
    release()
    const current = run
    setPlaying(true)
    try {
      const catalog = await sdk.api.model.list({ location: { directory: directory() }, types: ["speech"] })
      const model = catalog.data.find((item) => item.enabled)
      if (!model) throw new Error(language.t("halo.voice.noSpeechModel"))
      const result = await sdk.api.experimental.generate.speech({
        model: { providerID: model.providerID, id: model.id },
        text,
      })
      if (current !== run) return
      const bytes = decodeBase64Bytes(result.audio.data)
      url = URL.createObjectURL(new Blob([bytes], { type: sniffAudioType(bytes) ?? result.audio.mime }))
      audio = new Audio(url)
      audio.onended = release
      audio.onerror = release
      await audio.play()
    } catch (error) {
      if (current !== run) return
      console.error("[halo-voice] speech failed", error)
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

/** A host can label its audio wrongly; the container magic decides what the browser can actually decode. */
function sniffAudioType(bytes: Uint8Array) {
  const head = (offset: number, magic: string) => magic.split("").every((char, i) => bytes[offset + i] === char.charCodeAt(0))
  if (head(0, "RIFF")) return "audio/wav"
  if (head(0, "OggS")) return "audio/ogg"
  if (head(0, "fLaC")) return "audio/flac"
  if (head(0, "ID3") || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return "audio/mpeg"
  if (head(4, "ftyp")) return "audio/mp4"
  return undefined
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
