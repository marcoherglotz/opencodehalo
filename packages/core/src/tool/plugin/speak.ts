export * as SpeakTool from "./speak.js"

import type { Context } from "@opencode/plugin/effect/plugin"
import { Effect, Schema, Stream } from "effect"
import { toolFailure } from "../runtime.js"
import { Generate } from "../../generate.js"
import { Model } from "../../model.js"

export const name = "speak"

export const description = [
  "Speaks text aloud to the user through the configured local speech model; the audio is played in their client.",
  "Call this when the user asks to hear something, or when a spoken answer is clearly what they want.",
  "The text is read out verbatim, so write it as natural speech: no markdown, code, paths or long lists.",
  "One call per utterance, and keep it short — long text is tiring to listen to.",
  "The audio also stays on the tool result, so the user can replay it there.",
].join("\n")

export const Input = Schema.Struct({
  text: Schema.String.check(Schema.isMinLength(1)).annotate({
    description: "The sentence to say out loud, written the way it should be spoken.",
  }),
})

export const Output = Schema.String

export const Plugin = {
  id: "opencode.tool.speak",
  effect: Effect.fn("SpeakTool.Plugin")(function* (ctx: Context) {
    const generate = yield* Generate.Service
    const models = yield* Model.Service

    // Registered only while a speech model is available, re-evaluated whenever the catalog changes.
    const wanted = models.available(["speech"]).pipe(Effect.map((available) => available.length > 0))
    let enabled = false
    yield* ctx.event.subscribe({ types: ["model.updated"] }).pipe(
      Stream.runForEach(() =>
        wanted.pipe(
          Effect.flatMap((next) => {
            if (next === enabled) return Effect.void
            enabled = next
            return ctx.tool.reload()
          }),
        ),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )
    enabled = yield* wanted

    yield* ctx.tool
      .transform((editor) => {
        if (!enabled) return
        editor.add({
          name,
          options: { codemode: false },
          description,
          input: Input,
          output: Output,
          execute: (input) =>
            Effect.gen(function* () {
              const model = (yield* models.available(["speech"]))[0]
              if (!model) return yield* Effect.fail(new Error("No speech model is configured."))
              const ref = `${model.providerID}/${model.id}`
              const result = yield* generate.speech({
                model: Model.Ref.make({ providerID: model.providerID, id: model.id }),
                text: input.text,
              })
              return {
                output: `Said aloud to the user on ${ref}: ${input.text}`,
                metadata: { speech: result.audio.data, speechMime: result.audio.mime },
              }
            }).pipe(Effect.mapError(toolFailure("Unable to speak"))),
        })
      })
      .pipe(Effect.orDie)
  }),
}
