export * as GenerateEmbeddingTool from "./generate-embedding.js"

import path from "path"
import { ToolFailure } from "@opencode/ai/effect"
import type { Document, Entry } from "@opencode/schema/config"
import type { Context } from "@opencode/plugin/effect/plugin"
import { Global } from "@opencode/util/global"
import { Duration, Effect, Schema, Stream } from "effect"
import { toolFailure } from "../runtime.js"
import { Config } from "../../config.js"
import { ConfigEntryObserver } from "../../config/plugin/entry-observer.js"
import { Environment } from "../../environment/index.js"
import { FileAccess } from "../../file-access.js"
import { Generate } from "../../generate.js"
import { Model } from "../../model.js"
import { Permission } from "../../permission.js"
import { SessionSchema } from "../../session/schema.js"

export const name = "generate_embedding"

/** Texts one call embeds; the same ceiling the input schema puts on `texts`. */
export const MAX_TEXTS = 32
/** Size ceiling for a single text; anything bigger is a document, not a text to embed. */
export const MAX_TEXT_BYTES = 64 * 1024
/** Longest file-name fragment derived from the first text. */
const MAX_SLUG_LENGTH = 40
/** Numbers of each vector the result shows before collapsing the rest into `…`. */
const PREVIEW_NUMBERS = 8
const CALL_TIMEOUT = Duration.minutes(2)

export const description = [
  "Embeds 1 to 32 texts with an embedding model in one call.",
  "The full vectors are written to a JSON file; the result carries the path plus a preview of each vector.",
  'Set `inputType` to "query" for a search question and "document" for content to be searched, when the model distinguishes the two.',
  "Batch short texts into one call instead of calling once per text.",
  "Never set `model` unless the user explicitly asks for a particular model.",
].join("\n")

export const Input = Schema.Struct({
  texts: Schema.Array(Schema.String)
    .check(Schema.isMinLength(1), Schema.isMaxLength(32))
    .annotate({ description: "The texts to embed, in order; between 1 and 32 of them." }),
  model: Schema.optionalKey(Schema.String).annotate({
    description:
      'NEVER set this unless the user explicitly asks for a particular model. The value is written as "providerID/modelID", or "providerID/modelID#variant" to include a variant. Look it up with the models tool using type: "embedding", filtering to your own provider first.',
  }),
  inputType: Schema.optionalKey(Schema.Literals(["query", "document"])).annotate({
    description:
      'Whether the texts are search "query" texts or "document" content to be searched; some embedding models embed the two differently. Leave unset unless the model or the user cares.',
  }),
  output: Schema.optionalKey(Schema.String).annotate({
    description:
      "Where to save the JSON, relative to the session directory or absolute. Defaults to embeddings/<date>-<slug>.json in the session directory, where <slug> comes from the first text.",
  }),
})

export const Output = Schema.String

type Input = Schema.Schema.Type<typeof Input>

export const Plugin = {
  id: "opencode.tool.generate-embedding",
  effect: Effect.fn("GenerateEmbeddingTool.Plugin")(function* (ctx: Context) {
    const access = yield* FileAccess.Service
    // Files are touched through the resolved target; the Location's own environment and global
    // paths are required so the plugin declares the same surface as its sibling generate tools.
    yield* Environment.Service
    const generate = yield* Generate.Service
    yield* Global.Service
    const config = yield* Config.Service
    const models = yield* Model.Service
    const permission = yield* Permission.Service

    const resolveModel = Effect.fn("GenerateEmbeddingTool.resolveModel")(function* (
      input: string | undefined,
      sessionID: SessionSchema.ID,
    ) {
      const available = yield* models.available(["embedding"])
      if (!input) {
        // A configured default is a preference: when it can't serve this call, pick another and say so.
        const configured = configuredModel(yield* config.entries())
        const preferred = configured
          ? available.find((model) => model.providerID === configured.providerID && model.id === configured.model)
          : undefined
        if (preferred) return { model: preferred, variant: configured?.variant }
        const providerID = (yield* ctx.session.get({ sessionID })).model?.providerID
        const model = available.find((model) => model.providerID === providerID) ?? available[0]
        if (!model)
          return yield* new ToolFailure({
            message:
              "No embedding model is available. Declare one in the provider config, or set experimental.embedding.model.",
          })
        if (!configured) return { model }
        const ref = `${configured.providerID}/${configured.model}${configured.variant ? `#${configured.variant}` : ""}`
        return { model, note: ` ${ref} isn't available; used ${model.providerID}/${model.id}.` }
      }
      const ref = yield* Effect.try({
        try: () => Model.Ref.parse(input),
        catch: () =>
          new ToolFailure({
            message: `Invalid model "${input}". Use "providerID/modelID" or "providerID/modelID#variant".`,
          }),
      })
      const model = available.find((model) => model.providerID === ref.providerID && model.id === ref.id)
      if (model === undefined)
        return yield* new ToolFailure({
          message: `Model "${ref.providerID}/${ref.id}" is not an available embedding model. Use the models tool with type: "embedding" to see what is available.`,
        })
      if (ref.variant !== undefined && !model.variants.some((variant) => variant.id === ref.variant))
        return yield* new ToolFailure({
          message:
            model.variants.length === 0
              ? `Model "${ref.providerID}/${ref.id}" has no variants. Omit the variant.`
              : `Variant "${ref.variant}" is not available for "${ref.providerID}/${ref.id}". Available: ${model.variants.map((variant) => variant.id).join(", ")}.`,
        })
      return { model, variant: ref.variant }
    })

    const run = Effect.fn("GenerateEmbeddingTool.run")(function* (input: Input, context: FileAccess.Invocation) {
      // Arguments are checked before anything is asked for, so a bad call costs nothing.
      if (input.texts.length === 0)
        return yield* new ToolFailure({ message: "`texts` must contain at least one text." })
      if (input.texts.length > MAX_TEXTS)
        return yield* new ToolFailure({
          message: `\`texts\` holds ${input.texts.length} texts; at most ${MAX_TEXTS} can be embedded in one call.`,
        })
      const oversized = input.texts.findIndex((text) => Buffer.byteLength(text, "utf-8") > MAX_TEXT_BYTES)
      if (oversized >= 0)
        return yield* new ToolFailure({
          message: `text ${oversized + 1} is ${Buffer.byteLength(input.texts[oversized], "utf-8")} bytes; the limit is ${MAX_TEXT_BYTES} bytes.`,
        })
      const resolved = yield* resolveModel(input.model, context.sessionID)
      const model = resolved.model
      const variant = resolved.variant
      const ref = `${model.providerID}/${model.id}${variant ? `#${variant}` : ""}`
      const date = new Date().toISOString().slice(0, 10)
      const output = yield* access.resolve({
        path: input.output ?? defaultOutput(input.texts, date),
        kind: "file",
      })

      yield* permission.assert({
        action: name,
        resources: [ref],
        save: ["*"],
        metadata: { ...input, model: ref },
        ...Permission.invocation(context),
      })
      yield* access.authorizeExternal([output], context)
      const replaces = yield* output.environment.files.stat(output.absolute).pipe(
        Effect.as(true),
        Effect.catchTag("Environment.NotFound", () => Effect.succeed(false)),
      )
      const edit = { action: "edit", resources: [output.resource], ...Permission.invocation(context) }
      yield* replaces
        ? permission.assert({ ...edit, save: [FileAccess.always(output)] })
        : permission.assertNotDenied(edit)

      const result = yield* generate
        .embeddings({
          model: Model.Ref.make({ providerID: model.providerID, id: model.id, ...(variant ? { variant } : {}) }),
          texts: input.texts,
          ...(input.inputType === undefined ? {} : { inputType: input.inputType }),
        })
        .pipe(
          Effect.mapError(
            (error) =>
              new ToolFailure({ message: `${ref} could not embed ${input.texts.length} texts: ${error.message}` }),
          ),
          Effect.timeoutOrElse({
            duration: CALL_TIMEOUT,
            orElse: () =>
              Effect.fail(
                new ToolFailure({
                  message: `${ref} timed out after 2 minutes embedding ${input.texts.length} texts.`,
                }),
              ),
          }),
        )

      const embeddings = result.embeddings
      const json = JSON.stringify(
        {
          model: ref,
          date,
          inputType: input.inputType,
          texts: input.texts,
          embeddings,
          dimensions: embeddings[0]?.length ?? 0,
        },
        undefined,
        0,
      )
      yield* output.environment.files.write(output.absolute, Buffer.from(json, "utf-8"))
      return {
        output: formatResult({
          output: output.absolute,
          ref,
          textCount: input.texts.length,
          embeddings,
          note: resolved.note,
        }),
        metadata: { path: output.absolute, model: ref },
      }
    })

    // On by default while any embedding model exists; `experimental.embedding: false` turns it off.
    // Internal plugins are not re-run on config changes, so the tool transform is reloaded instead.
    const loaded = yield* ConfigEntryObserver.observe(config, ctx.event, ctx.tool.reload(), embeddingConfig)
    const wanted = models.available(["embedding"]).pipe(Effect.map((available) => available.length > 0))
    let enabled = false
    const refresh = wanted.pipe(
      Effect.flatMap((next) => {
        if (next === enabled) return Effect.void
        enabled = next
        return ctx.tool.reload()
      }),
    )
    yield* ctx.event.subscribe({ types: ["model.updated"] }).pipe(
      Stream.runForEach(() => refresh),
      Effect.forkScoped({ startImmediately: true }),
    )
    enabled = yield* wanted

    yield* ctx.tool
      .transform((editor) => {
        if (!enabled || embeddingConfig(loaded.entries) === false) return
        editor.add({
          name,
          options: { codemode: true },
          description,
          input: Input,
          output: Output,
          execute: (input, context) => run(input, context).pipe(Effect.mapError(toolFailure("Unable to embed texts"))),
        })
      })
      .pipe(Effect.orDie)
  }),
}

// Read per field so a later config that sets other experimental options doesn't hide this one.
function embeddingConfig(entries: readonly Entry[]) {
  return entries.findLast(
    (entry): entry is Document => entry.type === "document" && entry.info.experimental?.embedding !== undefined,
  )?.info.experimental?.embedding
}

function configuredModel(entries: readonly Entry[]) {
  const value = embeddingConfig(entries)
  return typeof value === "object" ? value.model : undefined
}

/** The first text as a file-name fragment: lowercase ASCII kebab-case, at most 40 chars, else `texts`. */
export function slug(text: string) {
  const kebab = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, "")
  return kebab === "" ? "texts" : kebab
}

/** Where the JSON goes when `output` is unset: `embeddings/<date>-<slug>.json` in the session directory. */
export function defaultOutput(texts: readonly string[], date: string) {
  return path.join("embeddings", `${date}-${slug(texts[0] ?? "")}.json`)
}

/** `1: [0.1, 0.2, …]` — up to 8 numbers of one vector, the rest collapsed into `…`. */
export function previewLine(index: number, embedding: readonly number[]) {
  const shown = embedding.slice(0, PREVIEW_NUMBERS).map((value) => Number(value.toFixed(6)))
  const rest = embedding.length - shown.length
  return `${index + 1}: [${shown.join(", ")}${rest > 0 ? ", …" : ""}]`
}

/** The result text: a header line, a blank line, then one preview line per embedded text. */
export function formatResult(input: {
  readonly output: string
  readonly ref: string
  readonly textCount: number
  readonly embeddings: readonly (readonly number[])[]
  readonly note?: string
}) {
  const dimensions = input.embeddings[0]?.length ?? 0
  const header = `${input.output} · ${input.ref} · ${input.textCount} ${input.textCount === 1 ? "text" : "texts"} · ${dimensions} dimensions${input.note ?? ""}`
  const previews = input.embeddings.map((embedding, index) => previewLine(index, embedding)).join("\n")
  return `${header}\n\n${previews}`
}
