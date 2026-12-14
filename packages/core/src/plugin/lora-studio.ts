export * as LoraStudioPlugin from "./lora-studio.js"

import { define } from "@opencode/plugin/effect/plugin"
import type { Context } from "@opencode/plugin/effect/plugin"
import { LoraStudio } from "@opencode/schema/lora-studio"
import { Global } from "@opencode/util/global"
import { Duration, Effect, Schema, Scope } from "effect"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { Environment } from "../environment/index.js"
import { Session as SessionSchema } from "@opencode/schema/session"
import { Session } from "../session.js"
import { SessionMessage } from "../session/message.js"
import { toolFailure } from "../tool/runtime.js"
import { LoraStudioClient } from "./lora-studio/client.js"
import { LoraStudioConfig } from "./lora-studio/config.js"

/**
 * lora-studio: LoRA image generation on the sd.cpp host, driven from the side panel.
 *
 * The panel calls `generate` over RPC; this plugin forwards it to the host, follows the job, saves
 * the picture into the session's folder and, when the user asked for it, posts the chat notice.
 * No model is involved: the prompt is a local variable that goes into one HTTP body and nowhere
 * else — not into a session message, not into a log, not into a settings file.
 */

const name = "lora_studio"

export const description = [
  "Generates an image on the local sd.cpp host with a base model plus its LoRAs, outside the model path.",
  "Presets and their LoRAs come from the host's catalog; the panel and this tool share them.",
  "The picture is saved into the session's output folder and the saved path is returned.",
  "The host renders one image at a time; a second request is queued or refused while it is busy.",
].join("\n")

export const ToolInput = Schema.Struct({
  preset: Schema.String.check(Schema.isMinLength(1)).annotate({
    description: "Preset name from the host catalog, e.g. krea2-turbo.",
  }),
  prompt: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "The image prompt." }),
  width: Schema.optional(Schema.Number).annotate({
    description: "Width in pixels, a multiple of 8. Defaults to the preset's width.",
  }),
  height: Schema.optional(Schema.Number).annotate({
    description: "Height in pixels, a multiple of 8. Defaults to the preset's height.",
  }),
  steps: Schema.optional(Schema.Number).annotate({ description: "Sampling steps. Defaults to the preset's steps." }),
  seed: Schema.optional(Schema.Number).annotate({ description: "Omit, or pass -1, for a fresh random seed." }),
  format: Schema.optional(Schema.String).annotate({ description: '"png" (default), "jpg" or "webp".' }),
  image: Schema.optional(Schema.String).annotate({
    description:
      "Path to a local picture the model should work from; only presets whose model can see accept it.",
  }),
  refStrength: Schema.optional(Schema.Number).annotate({
    description: "Denoising strength for `image` on img2img hosts, 0.05..1 (ignored by seeing models).",
  }),
})
type ToolInput = Schema.Schema.Type<typeof ToolInput>

const POLL = Duration.seconds(1)
/** How many consecutive host read failures are tolerated before the job is called dead. */
const HOST_LOST = 30
const MAX_RUN = 40 * 60_000
// Chat-notice MIME for the saved picture; hosts may answer with other formats.
const IMAGE_MIMES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
}

interface Entry {
  job: LoraStudio.Job
  /** The host's own job id; this plugin's id is separate so a restart cannot lose the mapping. */
  remote: string
  directory: string
  /** Kept only to honour `keepInChat`; never written to disk, never returned by an RPC. */
  prompt: string
  startedAt: number
}

/** `2026-12-09-113004`, for a file name that sorts by time and holds no prompt. */
const stamp = (ms: number) => new Date(ms).toISOString().replaceAll(":", "").slice(0, 19)

/** The configured output folder nests under the session folder, unless it is already absolute. */
const nest = (base: string, configured: string): string =>
  configured.trim() === "" ? base : path.isAbsolute(configured) ? configured : path.join(base, configured)

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export const Plugin = define({
  id: "opencode.lora-studio",
  effect: Effect.fn("LoraStudioPlugin.Plugin")(function* (ctx: Context) {
    const global = yield* Global.Service
    const sessions = yield* Session.Service
    const environment = yield* Environment.Service
    const scope = yield* Scope.Scope
    const configPath = path.join(global.config, "lora-studio.json")

    const entries = new Map<string, Entry>()
    const order: string[] = []

    /** This machine's bootstrap file plus the token from its environment; the token never leaves the process. */
    const targets = (): Effect.Effect<
      { view: LoraStudioConfig.View; primary: LoraStudioClient.Target; fallback?: LoraStudioClient.Target },
      string
    > =>
      Effect.gen(function* () {
        const view = LoraStudioConfig.read(configPath)
        const token = process.env[view.local.tokenEnv]
        if (!token)
          return yield* Effect.fail(
            `${view.local.tokenEnv} is not set for this process, so ${view.local.baseURL} cannot be reached.`,
          )

        return {
          view,
          primary: { baseURL: view.local.baseURL, token } satisfies LoraStudioClient.Target,
          fallback: view.local.fallbackURL
            ? ({ baseURL: view.local.fallbackURL, token } satisfies LoraStudioClient.Target)
            : undefined,
        }
      })

    /** Tries the preferred address, then the fallback: a dead USB4 link must not take the panel down. */
    const host = <A>(fn: (target: LoraStudioClient.Target) => Promise<A>): Effect.Effect<A, string> =>
      Effect.gen(function* () {
        const { primary, fallback } = yield* targets()
        const attempt = (target: LoraStudioClient.Target) =>
          Effect.tryPromise(() => fn(target)).pipe(Effect.mapError(message))

        return yield* attempt(primary).pipe(
          Effect.catch((error) => (fallback ? attempt(fallback) : Effect.fail(error))),
        )
      })

    const readSettings = (): Effect.Effect<LoraStudio.Settings> =>
      Effect.gen(function* () {
        const view = LoraStudioConfig.read(configPath)
        const shared: { server?: LoraStudio.ServerDefaults; ui?: LoraStudio.UiSettings } = yield* host((target) =>
          LoraStudioClient.settings(target),
        ).pipe(Effect.catch(() => Effect.succeed({})))

        return {
          server: { ...LoraStudioConfig.DEFAULT_SERVER, ...shared.server, ...view.overrides.server },
          ui: { ...LoraStudioConfig.DEFAULT_UI, ...shared.ui, ...view.overrides.ui },
          local: view.local,
          configPath,
          ...(view.error ? { configError: view.error } : {}),
        } satisfies LoraStudio.Settings
      })

    // `rpc` is registered below and its handlers reach the watchers, which reach this. A direct
    // reference would make the plugin's own type circular, so the emitter is filled in afterwards.
    let emit: ((job: LoraStudio.Job) => Effect.Effect<void>) | undefined
    const publish = (entry: Entry): Effect.Effect<void> => (emit ? emit(entry.job) : Effect.void)

    const patch = (entry: Entry, next: Partial<LoraStudio.Job>) => {
      entry.job = { ...entry.job, ...next }
    }

    /** Brings the finished picture home and, when the user asked, lets the session see it. */
    const collect = (entry: Entry): Effect.Effect<void, string> =>
      Effect.gen(function* () {
        const local = entry.job
        const bytes = yield* host((target) => LoraStudioClient.image(target, entry.remote))
        const file = path.join(
          entry.directory,
          `${stamp(local.createdAt)}-${local.preset}-${local.width}x${local.height}.${local.format}`,
        )

        yield* environment.files.write(file, bytes).pipe(Effect.mapError(message))
        patch(entry, { path: file, bytes: bytes.length })
        if (!local.showInChat) return

        const applied = local.loraApplied
        const keepPrompt =
          LoraStudioConfig.read(configPath).overrides.ui?.keepInChat ?? LoraStudioConfig.DEFAULT_UI.keepInChat
        const text = [
          `lora-studio · ${local.preset} · ${local.width}×${local.height} · ${local.format}`,
          `Saved: ${file}`,
          ...(applied ? [`LoRA tensors applied: ${applied.applied}/${applied.expected}`] : []),
          ...(keepPrompt ? [`Prompt: ${entry.prompt}`] : []),
        ].join("\n")

        yield* sessions
          .synthetic({
            id: SessionMessage.ID.create(),
            sessionID: entry.job.sessionID as SessionSchema.ID,
            description: "lora-studio image",
            text,
            metadata: {
              source: "lora-studio",
              jobID: local.id,
              state: "completed",
              path: file,
              image: Buffer.from(bytes).toString("base64"),
              imageMime: IMAGE_MIMES[local.format] ?? `image/${local.format}`,
            },
          })
          .pipe(Effect.ignore)
      })

    const watch = (id: string): Effect.Effect<void> =>
      Effect.gen(function* () {
        const entry = entries.get(id)
        if (!entry) return
        let lost = 0

        while (true) {
          yield* Effect.sleep(POLL)
          const polled = yield* host((target) => LoraStudioClient.status(target, entry.remote)).pipe(
            Effect.map((remote) => ({ remote })),
            Effect.catch((error) => Effect.succeed({ failed: message(error) })),
          )

          if ("failed" in polled) {
            if (++lost > HOST_LOST) {
              patch(entry, { state: "error", error: polled.failed, finishedAt: Date.now() })
              yield* publish(entry)
              return
            }
            continue
          }

          lost = 0
          const remote = polled.remote
          patch(entry, {
            state: remote.state,
            // The host owns the final size and format (the SVG engine forces
            // svg); the generate echo only carries the request's defaults.
            width: remote.width,
            height: remote.height,
            format: remote.format,
            step: remote.step ?? null,
            total: remote.total ?? null,
            itPerS: remote.itPerS ?? null,
            etaS: remote.etaS ?? null,
            elapsedS: remote.elapsedS ?? null,
            ...(remote.loraApplied ? { loraApplied: remote.loraApplied } : {}),
            ...(remote.error ? { error: remote.error } : {}),
          })
          yield* publish(entry)

          if (remote.state === "done") {
            patch(entry, { finishedAt: Date.now() })
            yield* collect(entry).pipe(
              Effect.catch((error) =>
                Effect.logWarning("lora-studio could not save the image", { error: message(error) }),
              ),
            )
            yield* publish(entry)
            return
          }
          if (remote.state === "error" || remote.state === "cancelled") {
            patch(entry, { finishedAt: Date.now() })
            return
          }
          if (Date.now() - entry.startedAt > MAX_RUN) {
            patch(entry, {
              state: "error",
              error: `the host reported no result within ${MAX_RUN / 60_000} minutes`,
              finishedAt: Date.now(),
            })
            yield* publish(entry)
            return
          }
        }
      })

    /**
     * A local file becomes a host reference in two steps: read it, upload it, hand back the id.
     * Without a path nothing is read and nothing is uploaded.
     */
    const uploadLocal = (
      file: string | undefined,
      strength: number | undefined,
    ): Effect.Effect<LoraStudio.Reference | undefined, string> =>
      !file
        ? Effect.succeed(undefined)
        : Effect.gen(function* () {
            const bytes = yield* Effect.tryPromise({
              try: () => readFile(file),
              catch: (error) => `cannot read reference image ${file}: ${message(error)}`,
            })
            const ext = path.extname(file).toLowerCase()
            const kind = ext === ".jpg" || ext === ".jpeg" ? "jpg" : ext === ".webp" ? "webp" : "png"
            const uploaded = yield* host((target) =>
              LoraStudioClient.uploadReference(target, bytes.toString("base64"), kind),
            )

            return {
              id: uploaded.id,
              ...(strength !== undefined ? { strength } : {}),
            } satisfies LoraStudio.Reference
          })

    const start = (input: LoraStudio.GenerateInput): Effect.Effect<LoraStudio.Job, string> =>
      Effect.gen(function* () {
        const settings = yield* readSettings()
        const created = Date.now()
        const job: LoraStudio.Job = {
          id: `sdlora_${created.toString(36)}`,
          state: "queued",
          sessionID: input.sessionID,
          preset: input.preset,
          width: input.width ?? settings.server.width,
          height: input.height ?? settings.server.height,
          format: input.format ?? settings.server.format,
          createdAt: created,
          startedAt: null,
          finishedAt: null,
          elapsedS: null,
          step: null,
          total: null,
          itPerS: null,
          etaS: null,
          showInChat: input.showInChat,
        }
        const remote = yield* host((target) =>
          LoraStudioClient.generate(target, {
            preset: input.preset,
            prompt: input.prompt,
            ...(input.loras?.length ? { loras: input.loras } : {}),
            ...(input.width !== undefined ? { width: input.width } : {}),
            ...(input.height !== undefined ? { height: input.height } : {}),
            ...(input.steps !== undefined ? { steps: input.steps } : {}),
            ...(input.cfg !== undefined ? { cfg: input.cfg } : {}),
            ...(input.seed !== undefined && input.seed >= 0 ? { seed: input.seed } : {}),
            ...(input.format ? { format: input.format } : {}),
            ...(input.negative ? { negative: input.negative } : {}),
            ...(input.reference ? { reference: input.reference } : {}),
          }),
        )
        const base =
          input.directory ??
          (yield* sessions.get(input.sessionID as SessionSchema.ID).pipe(
            Effect.map((info) => String(info.location.directory)),
            Effect.catch(() => Effect.succeed(global.tmp)),
          ))
        const directory = nest(base, settings.local.outputDir)

        entries.set(job.id, { job, remote: remote.jobId, directory, prompt: input.prompt, startedAt: created })
        order.push(job.id)
        while (order.length > 50) order.shift()
        yield* watch(job.id).pipe(Effect.forkIn(scope, { startImmediately: true }))

        return job
      })

    const failed = (input: LoraStudio.GenerateInput, error: unknown): LoraStudio.Job => ({
      id: `sdlora_error_${Date.now().toString(36)}`,
      state: "error",
      sessionID: input.sessionID,
      preset: input.preset,
      width: input.width ?? 0,
      height: input.height ?? 0,
      format: input.format ?? "png",
      createdAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      elapsedS: null,
      step: null,
      total: null,
      itPerS: null,
      etaS: null,
      showInChat: input.showInChat,
      error: message(error),
    })

    const rpc = yield* ctx.rpc
      .register(LoraStudio.Definition, {
        health: () =>
          Effect.gen(function* () {
            const view = LoraStudioConfig.read(configPath)
            if (!process.env[view.local.tokenEnv])
              return {
                ok: false,
                reachable: false,
                baseURL: view.local.baseURL,
                busy: false,
                queued: 0,
                error: `${view.local.tokenEnv} is not set for this process`,
              } satisfies LoraStudio.Health

            return yield* host((target) => LoraStudioClient.health(target)).pipe(
              Effect.map((value) => ({ ...value, baseURL: view.local.baseURL, reachable: true })),
              Effect.catch((error) =>
                Effect.succeed({
                  ok: false,
                  reachable: false,
                  baseURL: view.local.baseURL,
                  busy: false,
                  queued: 0,
                  error: message(error),
                } satisfies LoraStudio.Health),
              ),
            )
          }),

        presets: () =>
          host((target) => LoraStudioClient.presets(target)).pipe(
            // A host that answers cfgScale as a number (the sd-lora service did until 2026-12-09)
            // must not fail the schema; the contract wants the string form the settings use too.
            Effect.map((value) => ({
              ok: true,
              presets: value.presets.map((preset) => ({
                ...preset,
                cfgScale: String(preset.cfgScale),
                refModes: preset.refModes ?? [],
              })),
            }) satisfies LoraStudio.Presets),
            Effect.catch((error) =>
              Effect.succeed({ ok: false, presets: [], error: message(error) } satisfies LoraStudio.Presets),
            ),
          ),

        settings: () => readSettings().pipe(Effect.orDie),

        saveSettings: (patchInput: LoraStudio.SettingsPatch) =>
          Effect.gen(function* () {
            const shared = {
              ...(patchInput.server ? { server: patchInput.server } : {}),
              ...(patchInput.ui ? { ui: patchInput.ui } : {}),
            }
            const onHost = Object.keys(shared).length
              ? yield* host((target) => LoraStudioClient.putSettings(target, shared)).pipe(
                  Effect.catch(() => Effect.succeed(false)),
                )
              : true
            // A host that serves no settings endpoint keeps the values as this machine's overrides instead.
            const file = onHost
              ? { ...(patchInput.local ? { local: patchInput.local } : {}) }
              : { ...shared, ...(patchInput.local ? { local: patchInput.local } : {}) }
            yield* Effect.promise(() => LoraStudioConfig.write(configPath, file))

            return yield* readSettings()
          }).pipe(Effect.orDie),

        generate: (input: LoraStudio.GenerateInput) =>
          start(input).pipe(Effect.catch((error) => Effect.succeed(failed(input, error)))),

        uploadReference: (input: { data: string; ext: "png" | "jpg" | "webp" }) =>
          host((target) => LoraStudioClient.uploadReference(target, input.data, input.ext)).pipe(Effect.orDie),

        status: (input: { id: string }) => Effect.succeed(entries.get(input.id)?.job ?? null),

        jobs: (input: { sessionID: string }) =>
          Effect.succeed({
            jobs: order
              .filter((id) => entries.get(id)?.job.sessionID === input.sessionID)
              .map((id) => entries.get(id)!.job),
          }),

        cancel: (input: { id: string }) =>
          Effect.gen(function* () {
            const entry = entries.get(input.id)
            if (!entry) return { cancelled: false }
            const cancelled = yield* host((target) => LoraStudioClient.cancel(target, entry.remote)).pipe(
              Effect.map((value) => value.cancelled),
              Effect.catch(() => Effect.succeed(false)),
            )
            if (cancelled) patch(entry, { state: "cancelled", finishedAt: Date.now() })
            yield* publish(entry)

            return { cancelled }
          }),
      })
      .pipe(Effect.orDie)

    emit = (job) => rpc.events.emit("progress", { job }).pipe(Effect.ignore)

    // The agent's own route to the same host. The panel stays the primary path; this exists because
    // not every picture is a private one.
    yield* ctx.tool
      .transform((editor) => {
        editor.add({
          name,
          options: { codemode: false },
          description,
          input: ToolInput,
          output: Schema.String,
          execute: (input: ToolInput, context) =>
            Effect.gen(function* () {
              const { image, refStrength, ...rest } = input
              // A reference picture travels in two steps: upload it once, then name its id.
              const reference = yield* uploadLocal(image, refStrength)
              const job = yield* start({
                ...rest,
                ...(reference ? { reference } : {}),
                sessionID: context.sessionID,
                showInChat: false,
              })
              // The caller asked for this picture and needs its path back, so the tool waits.
              const settled = yield* Effect.gen(function* () {
                while (true) {
                  const current = entries.get(job.id)
                  if (!current) return "lost" as const
                  if (current.job.state !== "queued" && current.job.state !== "running") return current.job
                  yield* Effect.sleep(POLL)
                }
              })

              if (settled === "lost") return { output: `lora-studio lost track of ${job.id}; check the host.` }
              if (settled.state !== "done")
                return { output: `lora-studio ${settled.state}: ${settled.error ?? "no detail"}` }
              const applied = settled.loraApplied

              return {
                output: `Saved ${settled.path ?? "an image"} with preset ${settled.preset} at ${settled.width}x${settled.height}${
                  applied ? `, LoRA tensors ${applied.applied}/${applied.expected}` : ""
                }.`,
                metadata: { path: settled.path, preset: settled.preset, loraApplied: settled.loraApplied },
              }
            }).pipe(Effect.mapError(toolFailure("Unable to generate with lora-studio"))),
        })
      })
      .pipe(Effect.orDie)
  }),
})
