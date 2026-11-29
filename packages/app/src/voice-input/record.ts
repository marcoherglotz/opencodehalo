import { encodeWav } from "./wav"

export interface WavRecording {
  readonly mime: "audio/wav"
  readonly data: string
}

export interface ActiveRecording {
  stop(): Promise<WavRecording>
}

/** Records through MediaRecorder and decodes to PCM16 WAV, which Halogen's ASR route expects. */
export async function startRecording(): Promise<ActiveRecording> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone access is not available in this browser")
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: false,
  })
  const recorder = new MediaRecorder(stream)
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve()
  })
  recorder.start()
  return {
    async stop() {
      if (recorder.state !== "inactive") {
        recorder.stop()
        await stopped
      }
      stream.getTracks().forEach((track) => track.stop())
      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" })
      const context = new AudioContext()
      let decoded: AudioBuffer
      try {
        decoded = await context.decodeAudioData(await blob.arrayBuffer())
      } finally {
        await context.close()
      }
      // Halogen resamples any rate, but 16 kHz is the ASR model's native band and a third of the payload.
      const resampled = await resample(decoded, 16_000)
      return { mime: "audio/wav", data: encodeWav(resampled) }
    },
  }
}

async function resample(audio: AudioBuffer, rate: number): Promise<AudioBuffer> {
  if (audio.sampleRate === rate) return audio
  const frames = Math.max(1, Math.ceil(audio.duration * rate))
  const offline = new OfflineAudioContext(1, frames, rate)
  const source = offline.createBufferSource()
  source.buffer = audio
  source.connect(offline.destination)
  source.start()
  return offline.startRendering()
}
