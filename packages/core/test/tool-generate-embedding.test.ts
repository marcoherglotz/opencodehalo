import { describe, expect } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Config } from "@opencode/core/config"
import { Bus } from "@opencode/core/bus"
import { Generate } from "@opencode/core/generate"
import { Location } from "@opencode/core/location"
import { Model } from "@opencode/core/model"
import { Permission } from "@opencode/core/permission"
import { Plugin } from "@opencode/core/plugin"
import { PluginHost } from "@opencode/core/plugin/host"
import { Provider } from "@opencode/core/provider"
import { Session } from "@opencode/core/session"
import { Tool } from "@opencode/core/tool"
import { GenerateEmbeddingTool } from "@opencode/core/tool/plugin/generate-embedding"
import { OpenCodeTools } from "@opencode/core/tool/plugin/opencode"
import { Document, Event, Info } from "@opencode/schema/config"
import { ConfigExperimental } from "@opencode/schema/config/experimental"
import type { EmbeddingRequest, EmbeddingResult } from "@opencode/schema/generate"
import { Effect, Layer, Schedule } from "effect"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, toolIdentity } from "./lib/tool"
import { makePluginTestLayer } from "./plugin/fixture"

// A 3-number vector and a 10-number one, so the preview's `…` truncation is exercised.
const SHORT = [0.5, -0.25, 1.5]
const LONG = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.9375]

const fixture = {
  requests: [] as EmbeddingRequest[],
  assertions: [] as Permission.AssertInput[],
  checked: [] as Permission.AssertInput[],
  embeddings: [SHORT, LONG] as number[][],
  failure: undefined as Generate.Error | undefined,
  deny: undefined as string | undefined,
}

const it = testEffect(
  makePluginTestLayer(
    permissionLayer({
      assertNotDenied: (input) => Effect.sync(() => void fixture.checked.push(input)),
      assert: (input) =>
        Effect.sync(() => void fixture.assertions.push(input)).pipe(
          Effect.andThen(
            fixture.deny === input.action
              ? Effect.fail(
                  new Permission.BlockedError({ rules: [], permission: input.action, resources: input.resources }),
                )
              : Effect.void,
          ),
        ),
    }),
    Layer.succeed(
      Generate.Service,
      Generate.Service.of({
        text: () => Effect.die("unused"),
        image: () => Effect.die("unused"),
        embeddings: (input) =>
          Effect.sync(() => void fixture.requests.push(input)).pipe(
            Effect.andThen(
              Effect.suspend(() => {
                const result: EmbeddingResult = { embeddings: fixture.embeddings }
                return fixture.failure ? Effect.fail(fixture.failure) : Effect.succeed(result)
              }),
            ),
          ),
        decisions: () => Effect.die("unused"),
        speech: () => Effect.die("unused"),
        transcription: () => Effect.die("unused"),
        video: {
          start: () => Effect.die("unused"),
          status: () => Effect.die("unused"),
          result: () => Effect.die("unused"),
          cancel: () => Effect.die("unused"),
        },
      }),
    ),
  ),
)

const seedModel = (providerID: string, id: string, type: Model.Type) =>
  Effect.gen(function* () {
    const catalog = yield* Provider.Service
    yield* catalog.transform((editor) =>
      editor.models.update(Provider.ID.make(providerID), Model.ID.make(id), (model) => {
        model.type = type
      }),
    )
  })

const chatModel = (providerID: string, id: string) => seedModel(providerID, id, "chat")
const embeddingModel = (providerID: string, id: string) => seedModel(providerID, id, "embedding")

const setup = (providerID = "test") =>
  Effect.gen(function* () {
    fixture.requests.length = 0
    fixture.assertions.length = 0
    fixture.checked.length = 0
    fixture.embeddings = [SHORT, LONG]
    fixture.failure = undefined
    fixture.deny = undefined
    const plugins = yield* Plugin.Service
    const sessions = yield* Session.Service
    const location = yield* Location.Service
    const host = yield* PluginHost.make(plugins, "test")
    yield* GenerateEmbeddingTool.Plugin.effect(host)
    yield* OpenCodeTools.Plugin.effect(host)
    const session = yield* sessions.create({
      location: Location.Ref.make({ directory: location.directory }),
      model: Model.Ref.make({ providerID: Provider.ID.make(providerID), id: Model.ID.make("embedder") }),
    })
    const registry = yield* Tool.Service
    const run = (input: Record<string, unknown>) =>
      executeTool(registry, {
        sessionID: session.id,
        ...toolIdentity,
        call: {
          type: "tool-call",
          id: `call-${JSON.stringify(input)}`,
          name: GenerateEmbeddingTool.name,
          input,
        },
      })
    return { session, run, directory: location.directory }
  })

const configure = (embedding: ConfigExperimental.Info["embedding"]) =>
  Effect.gen(function* () {
    const config = yield* Config.Test
    yield* config.setEntries([
      new Document({
        type: "document",
        info: new Info({ experimental: new ConfigExperimental.Info({ embedding }) }),
      }),
    ])
    const bus = yield* Bus.Service
    yield* bus.publish(Event.Updated, {})
  })

const configuredModel = (providerID: string, model: string) => ({
  providerID: Provider.ID.make(providerID),
  model: Model.ID.make(model),
})

const ref = (providerID: string, id: string) =>
  Model.Ref.make({ providerID: Provider.ID.make(providerID), id: Model.ID.make(id) })

const registered = Tool.Service.use((registry) => registry.list()).pipe(
  Effect.map((tools) =>
    tools.some((tool) => tool.name === GenerateEmbeddingTool.name && tool.options?.codemode === true),
  ),
)
// Catalog and config changes reach the tool through events, so wait for them instead of a fixed delay.
const until = (expected: boolean) =>
  registered.pipe(
    Effect.repeat({ until: (value) => value === expected, schedule: Schedule.spaced("5 millis") }),
    Effect.timeout("10 seconds"),
  )

const failure = (result: { readonly error?: { readonly message: string } }) => result.error?.message

describe("generate_embedding", () => {
  it.live("is registered only while an embedding model is available", () =>
    Effect.gen(function* () {
      yield* chatModel("test", "chat-only")
      yield* setup()
      expect(yield* until(false)).toBe(false)
      yield* embeddingModel("test", "embedder")
      expect(yield* until(true)).toBe(true)
    }),
  )

  it.live("is on by default and off with experimental.embedding: false", () =>
    Effect.gen(function* () {
      yield* embeddingModel("test", "embedder")
      yield* setup()
      expect(yield* until(true)).toBe(true)
      yield* configure(false)
      expect(yield* until(false)).toBe(false)
      yield* configure(true)
      expect(yield* until(true)).toBe(true)
      yield* configure({ model: configuredModel("test", "embedder") })
      expect(yield* until(true)).toBe(true)
    }),
  )

  it.live("uses the configured model unless the agent picks one, and says when it falls back", () =>
    Effect.gen(function* () {
      yield* embeddingModel("test", "embedder")
      yield* embeddingModel("other", "backup")
      yield* chatModel("other", "chat-only")
      yield* configure({ model: configuredModel("other", "chat-only") })
      const { run } = yield* setup()

      // A configured model that can't embed is skipped, and the result says why.
      const fallback = yield* run({ texts: ["alpha", "beta"] })
      expect(failure(fallback)).toBeUndefined()
      expect(fixture.requests[0]?.model).toEqual(ref("test", "embedder"))
      expect(fallback.output).toContain("other/chat-only isn't available; used test/embedder.")
      // A named model that can't embed is refused outright; only the configured default falls back.
      expect(failure(yield* run({ texts: ["alpha"], model: "other/chat-only" }))).toContain(
        'Model "other/chat-only" is not an available embedding model.',
      )
      expect(fixture.requests).toHaveLength(1)

      // An explicit model wins over the configured one.
      yield* configure({ model: configuredModel("test", "embedder") })
      yield* run({ texts: ["alpha"], model: "other/backup" })
      expect(fixture.requests[1]?.model).toEqual(ref("other", "backup"))

      // The configured model is used when it is available, and the note disappears.
      const configured = yield* run({ texts: ["alpha"] })
      expect(failure(configured)).toBeUndefined()
      expect(configured.output).not.toContain("used")
      expect(fixture.requests[2]?.model).toEqual(ref("test", "embedder"))
    }),
  )

  it.live("writes the vectors to a JSON file and asks the matching permissions", () =>
    Effect.gen(function* () {
      yield* embeddingModel("test", "embedder")
      const { run, directory } = yield* setup()
      const date = new Date().toISOString().slice(0, 10)
      const result = yield* run({ texts: ["Alpha Beta", "gamma"], inputType: "query" })
      expect(failure(result)).toBeUndefined()
      const output = path.join(directory, `embeddings/${date}-alpha-beta.json`)
      expect(result.metadata).toEqual({ path: output, model: "test/embedder" })
      expect((yield* Effect.promise(() => fs.readFile(output))).toString("utf-8")).toBe(
        JSON.stringify({
          model: "test/embedder",
          date,
          inputType: "query",
          texts: ["Alpha Beta", "gamma"],
          embeddings: [SHORT, LONG],
          dimensions: 3,
        }),
      )
      expect(fixture.requests[0]).toEqual({
        model: ref("test", "embedder"),
        texts: ["Alpha Beta", "gamma"],
        inputType: "query",
      })
      // Using the model is approved; a brand-new output file only has to clear the deny rules.
      expect(fixture.assertions.map((item) => item.action)).toEqual(["generate_embedding"])
      expect(fixture.assertions[0]?.resources).toEqual(["test/embedder"])
      expect(fixture.checked.map((item) => item.action)).toEqual(["edit"])
      expect(fixture.checked[0]?.resources).toEqual([`embeddings/${date}-alpha-beta.json`])
    }),
  )

  it.live("answers with a header line and one preview line per vector", () =>
    Effect.gen(function* () {
      yield* embeddingModel("test", "embedder")
      const { run, directory } = yield* setup()
      const date = new Date().toISOString().slice(0, 10)
      const result = yield* run({ texts: ["Alpha Beta", "gamma"] })
      const output = path.join(directory, `embeddings/${date}-alpha-beta.json`)
      expect(result.output).toBe(
        [
          `${output} · test/embedder · 2 texts · 3 dimensions`,
          "",
          "1: [0.5, -0.25, 1.5]",
          "2: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, …]",
        ].join("\n"),
      )
    }),
  )

  it.live("rejects invalid arguments before calling Generate", () =>
    Effect.gen(function* () {
      yield* embeddingModel("test", "embedder")
      const { run } = yield* setup()

      // The 1..32 bounds live on the input schema; a decoded call still re-checks them.
      expect(failure(yield* run({ texts: [] }))).toContain('Invalid arguments for tool "generate_embedding"')
      expect(failure(yield* run({ texts: Array.from({ length: 33 }, (_, index) => `text ${index}`) }))).toContain(
        'Invalid arguments for tool "generate_embedding"',
      )
      expect(failure(yield* run({ texts: ["x".repeat(64 * 1024 + 1)] }))).toContain(
        `text 1 is ${64 * 1024 + 1} bytes; the limit is ${64 * 1024} bytes.`,
      )
      expect(failure(yield* run({ texts: ["x"], model: "not-a-ref" }))).toContain(
        'Invalid model "not-a-ref". Use "providerID/modelID" or "providerID/modelID#variant".',
      )
      expect(fixture.requests).toEqual([])
    }),
  )

  it.live("reports a generation failure as a tool failure", () =>
    Effect.gen(function* () {
      yield* embeddingModel("test", "embedder")
      const { run } = yield* setup()
      fixture.failure = new Generate.ProviderRequestError({
        providerID: Provider.ID.make("test"),
        reason: "provider",
        message: "upstream refused the texts",
      })
      const result = yield* run({ texts: ["alpha", "beta"] })
      expect(failure(result)).toBe("test/embedder could not embed 2 texts: upstream refused the texts")
      expect(fixture.requests).toHaveLength(1)
    }),
  )

  it.live("derives file names and previews from the texts", () =>
    Effect.sync(() => {
      expect(GenerateEmbeddingTool.slug("Hello, World!")).toBe("hello-world")
      expect(GenerateEmbeddingTool.slug("日本語")).toBe("texts")
      expect(GenerateEmbeddingTool.slug("a".repeat(60))).toBe("a".repeat(40))
      expect(GenerateEmbeddingTool.defaultOutput(["Hello, World!"], "2026-12-02")).toBe(
        "embeddings/2026-12-02-hello-world.json",
      )
      expect(GenerateEmbeddingTool.previewLine(0, SHORT)).toBe("1: [0.5, -0.25, 1.5]")
      expect(GenerateEmbeddingTool.previewLine(1, LONG)).toBe("2: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, …]")
      expect(
        GenerateEmbeddingTool.formatResult({
          output: "/tmp/x.json",
          ref: "test/embedder",
          textCount: 1,
          embeddings: [SHORT],
          note: " other/narrow isn't available; used test/embedder.",
        }),
      ).toBe(
        "/tmp/x.json · test/embedder · 1 text · 3 dimensions other/narrow isn't available; used test/embedder.\n\n1: [0.5, -0.25, 1.5]",
      )
    }),
  )
})
