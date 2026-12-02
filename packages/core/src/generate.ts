export * as Generate from "./generate.js"

import {
  ai,
  AI,
  AIError,
  Media,
  MediaPart,
  Message,
  TextPart,
  type VideoAspectRatio,
  type VideoModel,
  type VideoStatus,
} from "@opencode/ai/effect"
import type {
  DecisionRequest,
  DecisionResult,
  EmbeddingRequest,
  EmbeddingResult,
  ImageFile,
  ImageRequest,
  ImageResult,
  SpeechRequest,
  SpeechResult,
  TranscriptionRequest,
  TranscriptionResult,
  VideoRequest,
} from "@opencode/schema/generate"
import { Money } from "@opencode/schema/money"
import { SessionID } from "@opencode/schema/session-id"
import { absurd, Context, Effect, Layer, Schema, Stream } from "effect"
import { HttpClient } from "effect/http"
import { makeLocationNode } from "@opencode/util/effect/app-node"
import { AIHttpClient, aiClient, aiHttpClient } from "./effect/app-node-platform.js"
import { Integration } from "./integration.js"
import { ModelResolver } from "./model-resolver.js"
import { Model } from "./model.js"
import { ModelRetry } from "./model-retry.js"

export interface TextInput {
  readonly prompt: string
  readonly model?: Model.Ref
  /**
   * Images the model reads next to `prompt`, in order: what turns a text-only call into a vision
   * or an OCR one. `prompt` becomes the text part of the same user message.
   */
  readonly images?: readonly ImageFile[]
  readonly maxTokens?: number
  readonly temperature?: number
}

export interface VideoInput {
  readonly model: Model.Ref
  readonly prompt: string
  readonly start?: Media.ImageAsset
  readonly end?: Media.ImageAsset
  readonly references?: readonly Media.Asset[]
  readonly duration?: number
  readonly aspect?: VideoAspectRatio
  readonly resolution?: string
  readonly sound?: boolean
}

/** A public video request, whose media arrives as inline files. */
export function videoInput(input: VideoRequest): VideoInput {
  return {
    ...input,
    start: input.start && Media.image(Media.base64(input.start.data, input.start.mime)),
    end: input.end && Media.image(Media.base64(input.end.data, input.end.mime)),
    references: input.references?.map((file) => Media.base64(file.data, file.mime)),
  }
}

/** A finished video. `stream` downloads it as it is read, so a long video is never held in memory. */
export interface VideoFile {
  readonly mime: string
  readonly width?: number
  readonly height?: number
  readonly stream: Stream.Stream<Uint8Array, Error>
}

export class UnavailableError extends Schema.TaggedError<UnavailableError>()("Generate.UnavailableError", {
  message: Schema.String,
  service: Schema.optional(Schema.String),
}) {}

export class ModelNotFoundError extends Schema.TaggedError<ModelNotFoundError>()("Generate.ModelNotFoundError", {
  providerID: Schema.String,
  modelID: Schema.String,
  message: Schema.String,
}) {}

/** The model exists but cannot serve this request, such as a chat model asked for images. */
export class UnsupportedModelError extends Schema.TaggedError<UnsupportedModelError>()(
  "Generate.UnsupportedModelError",
  {
    providerID: Schema.String,
    modelID: Schema.String,
    capability: Schema.String,
    message: Schema.String,
  },
) {}

export class InvalidRequestError extends Schema.TaggedError<InvalidRequestError>()("Generate.InvalidRequestError", {
  message: Schema.String,
  field: Schema.optional(Schema.String),
}) {}

export const ProviderFailure = Schema.Literals([
  "authentication",
  "rate_limit",
  "content_filter",
  "invalid_request",
  "overloaded",
  "provider",
])

/** The provider rejected or failed the request after it was sent. */
export class ProviderRequestError extends Schema.TaggedError<ProviderRequestError>()("Generate.ProviderRequestError", {
  providerID: Schema.String,
  reason: ProviderFailure,
  message: Schema.String,
  status: Schema.optional(Schema.Int),
  retryAfterMs: Schema.optional(Schema.Int),
}) {}

export type Error =
  | ModelNotFoundError
  | UnsupportedModelError
  | InvalidRequestError
  | ProviderRequestError
  | UnavailableError

export interface Interface {
  readonly text: (input: TextInput) => Effect.Effect<string, Error>
  readonly image: (input: ImageRequest) => Effect.Effect<ImageResult, Error>
  readonly embeddings: (input: EmbeddingRequest) => Effect.Effect<EmbeddingResult, Error>
  readonly decisions: (input: DecisionRequest) => Effect.Effect<DecisionResult, Error>
  readonly speech: (input: SpeechRequest) => Effect.Effect<SpeechResult, Error>
  readonly transcription: (input: TranscriptionRequest) => Effect.Effect<TranscriptionResult, Error>
  /**
   * A video is a job: `start` submits it and returns the provider's job ID, which `status`, `result` and `cancel` read.
   * `result` returns every video the job made, at least one.
   */
  readonly video: {
    readonly start: (input: VideoInput) => Effect.Effect<{ readonly id: string }, Error>
    readonly status: (model: Model.Ref, id: string) => Effect.Effect<VideoStatus, Error>
    readonly result: (model: Model.Ref, id: string) => Effect.Effect<readonly VideoFile[], Error>
    /** Fails with `InvalidRequestError` when the provider has no way to cancel a job. */
    readonly cancel: (model: Model.Ref, id: string) => Effect.Effect<void, Error>
  }
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Generate") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const llm = yield* AI.Service
    const resolver = yield* ModelResolver.Service
    const models = yield* Model.Service
    const http = yield* AIHttpClient

    const runText = Effect.fn("Generate.text")(function* (input: TextInput) {
      const resolved = yield* resolver
        .resolve(input.model)
        .pipe(Effect.mapError((error) => resolutionError(input.model, "chat", error)))
      if (!resolved && input.model) return yield* missing(input.model, "chat")
      if (!resolved)
        return yield* new UnavailableError({ message: "No model specified and no supported model is available" })
      const generation = {
        ...(input.maxTokens === undefined ? {} : { maxTokens: input.maxTokens }),
        ...(input.temperature === undefined ? {} : { temperature: input.temperature }),
      }
      // Gateways require session attribution even for a stateless call; no Session is stored.
      const headers = { "x-opencode-session": SessionID.create() }
      const response = yield* llm
        .generate(
          input.images?.length
            ? ai.request({
                model: resolved.model,
                // `prompt` becomes the text part of the message the images are attached to.
                messages: [
                  Message.user([
                    TextPart.make(input.prompt),
                    ...input.images.map((image) => MediaPart.make(Media.base64(image.data, image.mime))),
                  ]),
                ],
                ...generation,
                http: { headers },
              })
            : ai.request({ model: resolved.model, prompt: input.prompt, ...generation, http: { headers } }),
        )
        .pipe(
          ModelRetry.retryOneShot,
          Effect.mapError((error) => providerError(resolved.ref, error)),
        )
      return Message.text(response.message)
    })

    // A ref no model of this type has: another type's model (422) or no model at all (404).
    const missing = Effect.fnUntraced(function* (ref: Model.Ref, type: Model.Type) {
      const other = (yield* models.available([
        "chat",
        "image",
        "video",
        "decision",
        "speech",
        "transcription",
        "embedding",
      ])).find((model) => model.providerID === ref.providerID && model.id === ref.id)
      if (other)
        return yield* new UnsupportedModelError({
          providerID: ref.providerID,
          modelID: ref.id,
          capability: type,
          message: `${ref.providerID}/${ref.id} is a ${other.type ?? "chat"} model, not a ${type} model`,
        })
      return yield* new ModelNotFoundError({
        providerID: ref.providerID,
        modelID: ref.id,
        message: `Model not found: ${ref.providerID}/${ref.id}`,
      })
    })

    const image = Effect.fn("Generate.image")(function* (input: ImageRequest) {
      const model = yield* resolver
        .resolveImage(input.model)
        .pipe(Effect.mapError((error) => resolutionError(input.model, "image", error)))
      if (!model) return yield* missing(input.model, "image")
      // `ai.image.generate` turns an invalid request into a typed error; building it with `ai.image.request` would throw.
      const response = yield* ai.image
        .generate({
          model,
          prompt: input.prompt,
          images: input.images?.map((file) => Media.base64(file.data, file.mime)),
          n: input.n,
          aspect: input.aspect,
          resolution: input.resolution,
        })
        .pipe(
          Effect.provideService(AI.Service, llm),
          ModelRetry.retryOneShot,
          Effect.mapError((error) => providerError(input.model, error)),
        )
      // URL results are downloaded so every image comes back inline, like the request's own files.
      // Materializing also detects the type of a downloaded image from its bytes when the URL didn't say.
      const outputs = yield* Effect.forEach(response.images, (asset) =>
        asset.materialize().pipe(
          Effect.flatMap((image) =>
            image.base64().pipe(Effect.map((data) => ({ type: "image" as const, data, mime: image.mediaType }))),
          ),
          Effect.provideService(HttpClient.HttpClient, http),
          Effect.mapError((error) => providerError(input.model, error)),
        ),
      )
      const usage = response.usage
      return {
        images: outputs,
        ...(usage?.inputTokens === undefined && usage?.outputTokens === undefined
          ? {}
          : { tokens: { input: usage.inputTokens, output: usage.outputTokens } }),
        ...(response.native ? { native: plainJson(response.native) } : {}),
      } satisfies ImageResult
    })

    const embeddings = Effect.fn("Generate.embeddings")(function* (input: EmbeddingRequest) {
      const model = yield* resolver
        .resolveEmbedding(input.model)
        .pipe(Effect.mapError((error) => resolutionError(input.model, "embedding", error)))
      if (!model) return yield* missing(input.model, "embedding")
      const response = yield* ai.embedding
        .generate({
          model,
          values: input.texts,
          ...(input.inputType === undefined ? {} : { inputType: input.inputType }),
          ...(input.dimensions === undefined ? {} : { dimensions: input.dimensions }),
        })
        .pipe(
          Effect.provideService(AI.Service, llm),
          ModelRetry.retryOneShot,
          Effect.mapError((error) => providerError(input.model, error)),
        )
      return {
        embeddings: response.embeddings,
        ...(response.usage?.inputTokens === undefined ? {} : { tokens: { input: response.usage.inputTokens } }),
        ...(response.native ? { native: plainJson(response.native) } : {}),
      } satisfies EmbeddingResult
    })

    const decisions = Effect.fn("Generate.decisions")(function* (input: DecisionRequest) {
      const model = yield* resolver
        .resolveDecision(input.model)
        .pipe(Effect.mapError((error) => resolutionError(input.model, "decision", error)))
      if (!model) return yield* missing(input.model, "decision")
      const response = yield* ai.decision
        .generate({
          model,
          input: input.input.map((part) =>
            part.type === "file"
              ? { type: "media" as const, media: Media.base64(part.data, part.mime), filename: part.name }
              : part,
          ),
          questions: input.questions,
        })
        .pipe(
          Effect.provideService(AI.Service, llm),
          ModelRetry.retryOneShot,
          Effect.mapError((error) => providerError(input.model, error)),
        )
      const usage = response.usage
      return {
        answers: response.answers,
        ...(usage?.cost?.source === "provider" ? { cost: Money.USD.make(usage.cost.usd) } : {}),
        ...(usage?.inputTokens === undefined && usage?.outputTokens === undefined
          ? {}
          : { tokens: { input: usage.inputTokens, output: usage.outputTokens } }),
        ...(response.native ? { native: plainJson(response.native) } : {}),
      } satisfies DecisionResult
    })

    const speech = Effect.fn("Generate.speech")(function* (input: SpeechRequest) {
      const model = yield* resolver
        .resolveSpeech(input.model)
        .pipe(Effect.mapError((error) => resolutionError(input.model, "speech", error)))
      if (!model) return yield* missing(input.model, "speech")
      const response = yield* ai.speech
        .generate({
          model,
          text: input.text,
          ...(input.voice === undefined ? {} : { voice: input.voice }),
          ...(input.format === undefined ? {} : { format: input.format }),
          ...(input.language === undefined ? {} : { language: input.language }),
          ...(input.instructions === undefined ? {} : { instructions: input.instructions }),
          ...(input.speed === undefined ? {} : { speed: input.speed }),
        })
        .pipe(
          Effect.provideService(AI.Service, llm),
          ModelRetry.retryOneShot,
          Effect.mapError((error) => providerError(input.model, error)),
        )
      const data = yield* response.audio.base64().pipe(
        Effect.provideService(HttpClient.HttpClient, http),
        Effect.mapError((error) => providerError(input.model, error)),
      )
      return {
        audio: { data, mime: response.audio.mediaType },
        ...(response.timestamps === undefined ? {} : { timestamps: response.timestamps }),
      } satisfies SpeechResult
    })

    const transcription = Effect.fn("Generate.transcription")(function* (input: TranscriptionRequest) {
      const model = yield* resolver
        .resolveTranscription(input.model)
        .pipe(Effect.mapError((error) => resolutionError(input.model, "transcription", error)))
      if (!model) return yield* missing(input.model, "transcription")
      const response = yield* ai.transcription
        .generate({
          model,
          audio: Media.base64(input.audio.data, input.audio.mime),
          ...(input.language === undefined ? {} : { language: input.language }),
          ...(input.prompt === undefined ? {} : { prompt: input.prompt }),
          ...(input.timestamps === undefined ? {} : { timestamps: input.timestamps }),
        })
        .pipe(
          Effect.provideService(AI.Service, llm),
          ModelRetry.retryOneShot,
          Effect.mapError((error) => providerError(input.model, error)),
        )
      return {
        text: response.text,
        ...(response.segments === undefined ? {} : { segments: response.segments }),
        ...(response.language === undefined ? {} : { language: response.language }),
        ...(response.durationSeconds === undefined ? {} : { durationSeconds: response.durationSeconds }),
      } satisfies TranscriptionResult
    })

    const video = Effect.fnUntraced(function* <A, R>(
      ref: Model.Ref,
      run: (model: VideoModel) => Effect.Effect<A, AIError, R>,
    ) {
      const model = yield* resolver
        .resolveVideo(ref)
        .pipe(Effect.mapError((error) => resolutionError(ref, "video", error)))
      if (!model) return yield* missing(ref, "video")
      return yield* run(model).pipe(
        Effect.provideService(AI.Service, llm),
        Effect.mapError((error) => providerError(ref, error)),
      )
    })

    const videoResult = Effect.fnUntraced(function* (ref: Model.Ref, id: string) {
      const response = yield* video(ref, (model) => ai.video.result(model, id))
      if (response.videos.length === 0)
        return yield* new ProviderRequestError({
          providerID: ref.providerID,
          reason: "provider",
          message: `${ref.providerID}/${ref.id} returned no video`,
        })
      return response.videos.map(
        (file): VideoFile => ({
          mime: file.mediaType,
          width: file.info?.width,
          height: file.info?.height,
          stream: file.stream().pipe(
            Stream.provideService(HttpClient.HttpClient, http),
            Stream.mapError((error) => providerError(ref, error)),
          ),
        }),
      )
    })

    const credentials = <A, E, R>(effect: Effect.Effect<A, E | Integration.AuthorizationError, R>) =>
      effect.pipe(
        Effect.catchTag(
          "Integration.Authorization",
          () => new UnavailableError({ message: "Generation credentials are unavailable" }),
        ),
      )

    return Service.of({
      text: (input) => credentials(runText(input)),
      image: (input) => credentials(image(input)),
      embeddings: (input) => credentials(embeddings(input)),
      decisions: (input) => credentials(decisions(input)),
      speech: (input) => credentials(speech(input)),
      transcription: (input) => credentials(transcription(input)),
      video: {
        // Submitting is paid and not idempotent, so it is never retried.
        start: (input) => credentials(video(input.model, (model) => ai.video.start({ ...input, model }))),
        status: (model, id) =>
          credentials(
            video(model, (resolved) =>
              ai.video.status(resolved, id).pipe(
                // An unreadable job state won't become readable on the next poll.
                Effect.catchIf(
                  (error) => error.reason._tag === "InvalidProviderOutput" && !error.isRetryable,
                  (error) => Effect.succeed<VideoStatus>({ status: "failed", error }),
                ),
              ),
            ),
          ),
        result: (model, id) => credentials(videoResult(model, id)),
        cancel: (model, id) => credentials(video(model, (resolved) => ai.video.cancel(resolved, id))),
      },
    })
  }),
)

// Provider metadata may hold undefined fields, which the JSON response schema rejects.
function plainJson(value: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value))
}

function resolutionError(ref: Model.Ref | undefined, type: Model.Type, error: ModelResolver.Error) {
  if (error._tag === "Integration.Authorization") return error
  if (!ref) return new UnavailableError({ message: error.message, service: error.providerID })
  switch (error._tag) {
    case "SessionRunnerModel.VariantUnavailableError":
      return new InvalidRequestError({ message: error.message, field: "model.variant" })
    case "SessionRunnerModel.UnsupportedPackageError":
      return new UnsupportedModelError({
        providerID: ref.providerID,
        modelID: ref.id,
        capability: type,
        message: `${ref.providerID}/${ref.id} has no ${type} API opencode can call (package ${error.package})`,
      })
    case "SessionRunnerModel.ModelConfigurationError":
    case "SessionRunnerModel.ModelInitializationError":
    case "SessionRunnerModel.UnresolvedProviderVariablesError":
    case "SessionRunnerModel.UnsupportedCompactionError":
      return new InvalidRequestError({ message: error.message, field: "model" })
    default:
      return absurd<never>(error)
  }
}

const providerFailure = {
  InvalidRequest: "invalid_request",
  Authentication: "authentication",
  RateLimit: "rate_limit",
  QuotaExceeded: "rate_limit",
  ContentPolicy: "content_filter",
  ProviderInternal: "provider",
  Transport: "provider",
  InvalidProviderOutput: "provider",
  UnknownProvider: "provider",
  Timeout: "provider",
  // `runText` calls `generate`, not `ai.text`, so it never sees a cut-off answer.
  AnswerCutOff: "provider",
  JobIncomplete: "provider",
} satisfies Record<Exclude<AIError["reason"]["_tag"], "UnsupportedOperation">, typeof ProviderFailure.Type>

function providerError(ref: Model.Ref, error: AIError) {
  const reason = error.reason
  if (reason._tag === "InvalidRequest" && reason.http === undefined)
    return new InvalidRequestError({ message: reason.message })
  if (reason._tag === "UnsupportedOperation") return new InvalidRequestError({ message: reason.message })
  const status = "http" in reason ? reason.http?.status : undefined
  const retryAfterMs = "retryAfterMs" in reason ? reason.retryAfterMs : undefined
  return new ProviderRequestError({
    providerID: ref.providerID,
    reason:
      reason._tag === "ProviderInternal" && (status === 503 || status === 529)
        ? "overloaded"
        : providerFailure[reason._tag],
    message: reason.message,
    ...(status === undefined ? {} : { status }),
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
  })
}

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [ModelResolver.node, Model.node, aiClient, aiHttpClient],
})
