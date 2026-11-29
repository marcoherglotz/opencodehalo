import { expect, test } from "bun:test"
import { INITIAL, transition, view, type State } from "./machine"

const recording = { stop: async () => ({ mime: "audio/wav" as const, data: "" }) }

function drive(state: State, ...events: Parameters<typeof transition>[1][]) {
  let current = state
  for (const event of events) {
    const next = transition(current, event)
    current = next.state
    if (event.type === "start") expect(next.effects).toEqual([{ type: "start.recording" }])
    if (event.type === "stop") expect(next.effects).toEqual([{ type: "transcribe", recording }])
  }
  return current
}

test("push-to-talk records, transcribes and returns to idle", () => {
  const idle = drive(
    INITIAL,
    { type: "start" },
    { type: "started", recording },
    { type: "stop" },
    { type: "transcribed" },
  )
  expect(idle).toBe(INITIAL)
  expect(view(idle).label).toBe("halo.voice.input")
})

test("a failed transcription is reported and can be retried", () => {
  const error = drive(
    INITIAL,
    { type: "start" },
    { type: "started", recording },
    { type: "stop" },
    { type: "failed.transcription", key: "halo.voice.transcriptionFailed", message: "offline" },
  )
  expect(error.type).toBe("error")
  expect(drive(error, { type: "start" }).type).toBe("starting")
})

test("results after disposal do not change the idle state", () => {
  const disposed = drive(INITIAL, { type: "start" }, { type: "started", recording }, { type: "disposed" })
  expect(disposed).toBe(INITIAL)
  expect(transition(disposed, { type: "transcribed" }).state).toBe(INITIAL)
})
