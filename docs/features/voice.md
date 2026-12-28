# Voice stack

Speech in, speech out — entirely fork-owned, with no upstream equivalent. Designed for
on-device inference (it was built around an NPU speech stack), but any OpenAI-compatible
endpoint that speaks the audio APIs works.

## Pieces

### Providers

A provider with `speech` and `transcription` model types, declared in `opencode.json`.
Each speech/transcription model must override the provider's `aisdk:` package with the
native `@opencode/ai/providers/openai-compatible/{speech,transcription}` entrypoints — the
generic AI-SDK loader rejects media models.

### The `speak` tool

`packages/core/src/tool/plugin/speak.ts` — the model speaks a reply aloud. The audio
reaches the client via tool-result `metadata` only: **never in the transcript, never in
model history**. A spoken answer does not bloat the context.

Custom-voice TTS needs a fixed `voice` (default `aiden`) and `language` via
`providerOptions`, coming from the provider's `settings`.

### Experimental routes

- `POST /api/experimental/generate/speech`
- `POST /api/experimental/generate/transcription`

Both typed in the SDK.

### Web push-to-talk

`packages/app/src/voice-input/` — records 16 kHz mono PCM16 WAV, sends it to the
transcription model, inserts the transcript into the composer. Assistant text gets a
read-aloud speaker button that runs the speech route. The CSP allows `blob:` media so
playback works.

## Files

- `packages/core/src/tool/plugin/speak.ts`
- `packages/app/src/voice-input/`
- speech/transcription factories on the openai-compatible provider
  (`packages/core/src/provider/…`)

## Rebase note

Upstream 2.4.3 started reading voice/embedding/transcription models from model config —
conceptually aligned, different implementation (`packages/core/src/voice.ts`). A merge must
keep the fork's routes and tools.