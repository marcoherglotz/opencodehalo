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
  // A generated answer that is ready to play but still waits for a gesture, kept per text so a second tap is instant.
  let ready: { text: string; url: string } | undefined
  // Each playback takes a number; a finished request that is no longer the newest one is dropped.
  let run = 0

  function release() {
    run += 1
    audio?.pause()
    audio = undefined
    if (url) URL.revokeObjectURL(url)
    url = undefined
    ready = undefined
    setPlaying(false)
  }

  onCleanup(release)

  async function speak(text: string) {
    if (ready?.text === text) return play(ready.url)
    release()
    const current = run
    // iOS only lets an element play once a gesture started it, and the request takes longer than that gesture lives.
    const element = unlock()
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
      const clip = URL.createObjectURL(new Blob([bytes], { type: sniffAudioType(bytes) ?? result.audio.mime }))
      url = clip
      ready = { text, url: clip }
      play(clip, element)
    } catch (error) {
      if (current !== run) return
      release()
      showToast(language.t("halo.voice.speechFailed", { message: errorMessage(error) }))
    }
  }

  function play(next: string, element = audio, quiet = false) {
    const target = element ?? new Audio()
    target.src = next
    target.onended = release
    target.onerror = release
    audio = target
    setPlaying(true)
    // A gesture that expired before the audio arrived leaves iOS refusing to play: the clip stays ready,
    // so the next tap starts it synchronously. A quiet start says nothing, for callers that only try.
    target.play().catch(() => {
      setPlaying(false)
      if (!quiet) showToast(language.t("halo.voice.tapToPlay"))
    })
  }

  function playData(data: string, mime: string, quiet = false) {
    release()
    const bytes = decodeBase64Bytes(data)
    const clip = URL.createObjectURL(new Blob([bytes], { type: sniffAudioType(bytes) ?? mime }))
    url = clip
    play(clip, undefined, quiet)
  }

  return { playing: playing as Accessor<boolean>, speak, playData, stop: release }
}

/** Starts a silent clip inside the click so iOS accepts a later play() on the same element. */
function unlock() {
  const element = new Audio(SILENCE)
  element.play().catch(() => {})
  return element
}

const SILENCE =
  "data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIA=="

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
