import type { ActiveRecording } from "./record"

export type ErrorKey =
  | "halo.voice.noTranscriptionModel"
  | "halo.voice.transcriptionFailed"
  | "halo.voice.microphoneUnavailable"

export type State =
  | { readonly type: "idle" }
  | { readonly type: "starting" }
  | { readonly type: "recording"; readonly recording: ActiveRecording }
  | { readonly type: "transcribing"; readonly recording: ActiveRecording }
  | { readonly type: "error"; readonly key: ErrorKey; readonly message: string }

export type Event =
  | { readonly type: "start" }
  | { readonly type: "started"; readonly recording: ActiveRecording }
  | { readonly type: "failed.start"; readonly key: ErrorKey; readonly message: string }
  | { readonly type: "stop" }
  | { readonly type: "transcribed" }
  | { readonly type: "failed.transcription"; readonly key: ErrorKey; readonly message: string }
  | { readonly type: "disposed" }

export type Effect =
  | { readonly type: "start.recording" }
  | { readonly type: "transcribe"; readonly recording: ActiveRecording }

export const INITIAL: State = Object.freeze({ type: "idle" })

const STARTING: State = Object.freeze({ type: "starting" })

export function transition(state: State, event: Event): { state: State; effects: Effect[] } {
  switch (event.type) {
    case "start":
      if (state.type !== "idle" && state.type !== "error") break
      return { state: STARTING, effects: [{ type: "start.recording" }] }
    case "started":
      if (state.type !== "starting") break
      return { state: { type: "recording", recording: event.recording }, effects: [] }
    case "failed.start":
      if (state.type !== "starting") break
      return { state: { type: "error", key: event.key, message: event.message }, effects: [] }
    case "stop":
      if (state.type !== "recording") break
      return { state: { type: "transcribing", recording: state.recording }, effects: [{ type: "transcribe", recording: state.recording }] }
    case "transcribed":
      if (state.type !== "transcribing") break
      return { state: INITIAL, effects: [] }
    case "failed.transcription":
      if (state.type !== "transcribing") break
      return { state: { type: "error", key: event.key, message: event.message }, effects: [] }
    case "disposed":
      return { state: INITIAL, effects: [] }
  }
  return { state, effects: [] }
}

export function view(state: State) {
  return {
    label:
      state.type === "transcribing"
        ? "halo.voice.transcribing"
        : state.type === "recording"
          ? "halo.voice.stop"
          : "halo.voice.input",
    icon: state.type === "recording" ? "stop" : "waveform",
    busy: state.type === "starting" || state.type === "transcribing",
  } as const
}
