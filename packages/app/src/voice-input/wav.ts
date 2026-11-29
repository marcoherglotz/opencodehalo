/** Convert a decoded recording to the 16-bit PCM WAV that the NPU transcription route accepts. */
export function encodeWav(audio: AudioBuffer): string {
  const channels = 1
  const bytesPerSample = 2
  const samples = audio.length
  const dataSize = samples * channels * bytesPerSample
  const bytes = new Uint8Array(44 + dataSize)
  const view = new DataView(bytes.buffer)

  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }

  writeText(0, "RIFF")
  view.setUint32(4, 36 + dataSize, true)
  writeText(8, "WAVE")
  writeText(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, audio.sampleRate, true)
  view.setUint32(28, audio.sampleRate * channels * bytesPerSample, true)
  view.setUint16(32, channels * bytesPerSample, true)
  view.setUint16(34, 16, true)
  writeText(36, "data")
  view.setUint32(40, dataSize, true)

  // Downmix to mono; both NPU speech models take a single channel.
  const input = audio.getChannelData(0)
  let offset = 44
  for (let i = 0; i < samples; i++) {
    const sample = Math.max(-1, Math.min(1, input[i]!))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
    offset += bytesPerSample
  }

  return base64(bytes)
}

function base64(bytes: Uint8Array): string {
  const chunk = 0x8000
  let binary = ""
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}
