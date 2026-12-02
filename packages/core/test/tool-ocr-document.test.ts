import { describe, expect } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Config } from "@opencode/core/config"
import { Bus } from "@opencode/core/bus"
import { Generate, type TextInput } from "@opencode/core/generate"
import { Location } from "@opencode/core/location"
import { Model } from "@opencode/core/model"
import { Permission } from "@opencode/core/permission"
import { Plugin } from "@opencode/core/plugin"
import { PluginHost } from "@opencode/core/plugin/host"
import { Provider } from "@opencode/core/provider"
import { Session } from "@opencode/core/session"
import { Tool } from "@opencode/core/tool"
import { OcrDocumentTool } from "@opencode/core/tool/plugin/ocr-document"
import { OpenCodeTools } from "@opencode/core/tool/plugin/opencode"
import { Document, Event, Info } from "@opencode/schema/config"
import { ConfigExperimental } from "@opencode/schema/config/experimental"
import { Effect, Layer, Schedule } from "effect"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, toolIdentity } from "./lib/tool"
import { makePluginTestLayer } from "./plugin/fixture"

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
const MARKDOWN = "# WELDER PERFORMANCE QUALIFICATION CERTIFICATE\n\nCertificate No.: ROT 2024.96028"

const fixture = {
  texts: [] as TextInput[],
  assertions: [] as Permission.AssertInput[],
  checked: [] as Permission.AssertInput[],
  answer: MARKDOWN,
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
        text: (input) =>
          Effect.sync(() => void fixture.texts.push(input)).pipe(
            Effect.andThen(
              Effect.suspend(() => (fixture.failure ? Effect.fail(fixture.failure) : Effect.succeed(fixture.answer))),
            ),
          ),
        image: () => Effect.die("unused"),
        embeddings: () => Effect.die("unused"),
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

const chatModel = (providerID: string, id: string, update: (model: Model.MutableInfo) => void = () => {}) =>
  Effect.gen(function* () {
    const catalog = yield* Provider.Service
    yield* catalog.transform((editor) =>
      editor.models.update(Provider.ID.make(providerID), Model.ID.make(id), (model) => {
        model.type = "chat"
        update(model)
      }),
    )
  })

const reader = (providerID = "test") =>
  chatModel(providerID, "reader", (model) => {
    model.capabilities.input = ["text", "image"]
    model.limit.output = 16384
  })

const setup = (providerID = "test") =>
  Effect.gen(function* () {
    fixture.texts.length = 0
    fixture.assertions.length = 0
    fixture.checked.length = 0
    fixture.answer = MARKDOWN
    fixture.failure = undefined
    fixture.deny = undefined
    const plugins = yield* Plugin.Service
    const sessions = yield* Session.Service
    const location = yield* Location.Service
    const host = yield* PluginHost.make(plugins, "test")
    yield* OcrDocumentTool.Plugin.effect(host)
    yield* OpenCodeTools.Plugin.effect(host)
    const session = yield* sessions.create({
      location: Location.Ref.make({ directory: location.directory }),
      model: Model.Ref.make({ providerID: Provider.ID.make(providerID), id: Model.ID.make("reader") }),
    })
    const registry = yield* Tool.Service
    const run = (input: Record<string, unknown>) =>
      executeTool(registry, {
        sessionID: session.id,
        ...toolIdentity,
        call: { type: "tool-call", id: `call-${JSON.stringify(input)}`, name: OcrDocumentTool.name, input },
      })
    return { session, run, directory: location.directory }
  })

const configure = (ocr_document: ConfigExperimental.Info["ocr_document"]) =>
  Effect.gen(function* () {
    const config = yield* Config.Test
    yield* config.setEntries([
      new Document({
        type: "document",
        info: new Info({ experimental: new ConfigExperimental.Info({ ocr_document }) }),
      }),
    ])
    const bus = yield* Bus.Service
    yield* bus.publish(Event.Updated, {})
  })

const configuredModel = (providerID: string, model: string) => ({
  providerID: Provider.ID.make(providerID),
  model: Model.ID.make(model),
})

const registered = Tool.Service.use((registry) => registry.list()).pipe(
  Effect.map((tools) => tools.some((tool) => tool.name === OcrDocumentTool.name && tool.options?.codemode === true)),
)
// Catalog and config changes reach the tool through events, so wait for them instead of a fixed delay.
const until = (expected: boolean) =>
  registered.pipe(
    Effect.repeat({ until: (value) => value === expected, schedule: Schedule.spaced("5 millis") }),
    Effect.timeout("10 seconds"),
  )

const failure = (result: { readonly error?: { readonly message: string } }) => result.error?.message

describe("ocr_document", () => {
  it.live("is registered only while a model that reads images is available", () =>
    Effect.gen(function* () {
      yield* chatModel("test", "text-only", (model) => {
        model.capabilities.input = ["text"]
      })
      yield* setup()
      expect(yield* until(false)).toBe(false)
      yield* reader()
      expect(yield* until(true)).toBe(true)
    }),
  )

  it.live("is on by default and off with experimental.ocr_document: false", () =>
    Effect.gen(function* () {
      yield* reader()
      yield* setup()
      expect(yield* until(true)).toBe(true)
      yield* configure(false)
      expect(yield* until(false)).toBe(false)
      yield* configure(true)
      expect(yield* until(true)).toBe(true)
      yield* configure({ model: configuredModel("test", "reader") })
      expect(yield* until(true)).toBe(true)
    }),
  )

  it.live("uses the configured model unless the agent picks one, and says when it falls back", () =>
    Effect.gen(function* () {
      yield* reader("test")
      yield* chatModel("other", "narrow", (model) => {
        model.capabilities.input = ["text"]
      })
      yield* configure({ model: configuredModel("other", "narrow") })
      const { run, directory } = yield* setup()
      yield* Effect.promise(() => fs.writeFile(path.join(directory, "scan.png"), Buffer.from(PNG, "base64")))

      // A configured model that can't read the document is skipped, and the result says why.
      const result = yield* run({ path: "scan.png" })
      expect(result.metadata).toMatchObject({ model: "test/reader" })
      expect(result.output).toContain("other/narrow isn't available; used test/reader.")
      // A named model that can't read images is refused outright; only the configured default falls back.
      expect(failure(yield* run({ path: "scan.png", model: "other/narrow" }))).toContain(
        'Model "other/narrow" is not an available model that reads images.',
      )

      yield* configure({ model: configuredModel("test", "reader") })
      expect(yield* run({ path: "scan.png" }).pipe(Effect.map((item) => item.output))).not.toContain("used")
    }),
  )

  it.live("reads an image, asks permission, and saves the Markdown next to it", () =>
    Effect.gen(function* () {
      yield* reader()
      const { run, directory } = yield* setup()
      yield* Effect.promise(() => fs.writeFile(path.join(directory, "scan.png"), Buffer.from(PNG, "base64")))

      const result = yield* run({ path: "scan.png" })
      const output = path.join(directory, "scan.ocr.md")
      expect(result.metadata).toEqual({ path: output, model: "test/reader", pages: "1" })
      expect(result.output).toBe(`${output} · test/reader · pages 1\n\n${MARKDOWN}`)
      expect((yield* Effect.promise(() => fs.readFile(output))).toString("utf-8")).toBe(MARKDOWN)
      // The model reads the page as base64, at the model's own output ceiling and without sampling.
      expect(fixture.texts).toEqual([
        {
          model: Model.Ref.make({ providerID: Provider.ID.make("test"), id: Model.ID.make("reader") }),
          prompt: OcrDocumentTool.DOCUMENT_MARKDOWN,
          images: [{ data: PNG, mime: "image/png", name: "scan.png" }],
          maxTokens: 16384,
          temperature: 0,
        },
      ])
      // Using the model and reading the document are both approved. A brand-new output file only has
      // to clear the deny rules, which is the lighter `assertNotDenied` check, not an approval prompt.
      expect(fixture.assertions.map((item) => item.action)).toEqual(["ocr_document", "read"])
      expect(fixture.assertions[0]?.resources).toEqual(["test/reader"])
      expect(fixture.assertions[1]?.resources).toEqual(["scan.png"])
      expect(fixture.checked.map((item) => item.action)).toEqual(["edit"])
      expect(fixture.checked[0]?.resources).toEqual(["scan.ocr.md"])
    }),
  )

  it.live("asks before reading a document outside the session and honours the answer", () =>
    Effect.gen(function* () {
      yield* reader()
      const { run } = yield* setup()
      yield* Effect.promise(() => fs.writeFile(path.join("/tmp", "opencode-ocr-test.png"), Buffer.from(PNG, "base64")))
      const asked = yield* run({
        path: "/tmp/opencode-ocr-test.png",
        output: path.join("/tmp", "opencode-ocr-test.ocr.md"),
      })
      expect(failure(asked)).toBeUndefined()
      yield* Effect.promise(() =>
        fs
          .rm(path.join("/tmp", "opencode-ocr-test.ocr.md"), { force: true })
          .then(() => fs.rm("/tmp/opencode-ocr-test.png", { force: true })),
      )
    }),
  )

  it.live("refuses a document it cannot read, and a pages range that is not a range", () =>
    Effect.gen(function* () {
      yield* reader()
      const { run, directory } = yield* setup()
      yield* Effect.promise(() => fs.writeFile(path.join(directory, "notes.txt"), "hello"))
      expect(failure(yield* run({ path: "notes.txt" }))).toContain("neither a PDF nor a PNG")
      expect(failure(yield* run({ path: "missing.png" }))).toContain("File not found: missing.png")

      yield* Effect.promise(() => fs.writeFile(path.join(directory, "scan.png"), Buffer.from(PNG, "base64")))
      expect(failure(yield* run({ path: "scan.png", pages: "1-" }))).toContain("`pages` must look like")
      expect(failure(yield* run({ path: "scan.png", pages: "1-3" }))).toContain("only applies to PDFs")
    }),
  )

  it.live("reports a generation failure as a tool failure", () =>
    Effect.gen(function* () {
      yield* reader()
      const { run, directory } = yield* setup()
      yield* Effect.promise(() => fs.writeFile(path.join(directory, "scan.png"), Buffer.from(PNG, "base64")))
      fixture.failure = new Generate.ProviderRequestError({
        providerID: Provider.ID.make("test"),
        reason: "provider",
        message: "upstream refused the image",
      })
      const result = yield* run({ path: "scan.png" })
      expect(failure(result)).toBe("test/reader could not read pages 1: upstream refused the image")
      expect(fixture.texts).toHaveLength(1)
    }),
  )

  it.live("names the pages a result covered", () =>
    Effect.sync(() => {
      expect(OcrDocumentTool.pageRange([])).toBe("")
      expect(OcrDocumentTool.pageRange([1])).toBe("1")
      expect(OcrDocumentTool.pageRange([1, 2, 3])).toBe("1-3")
      expect(OcrDocumentTool.pageRange([1, 2, 4, 6, 7])).toBe("1-2,4,6-7")
    }),
  )

  it.live("puts the Markdown next to the document, not next to the session", () =>
    Effect.sync(() => {
      expect(OcrDocumentTool.defaultOutput("scan.png", "/run")).toBe("scan.ocr.md")
      expect(OcrDocumentTool.defaultOutput("docs/deep/cert.pdf", "/run")).toBe("docs/deep/cert.ocr.md")
      expect(OcrDocumentTool.defaultOutput("/tmp/opencode-ocr-test.png", "/run")).toBe("/tmp/opencode-ocr-test.ocr.md")
      expect(OcrDocumentTool.defaultOutput("https://example.com/cert.pdf", "/run")).toBe("/run/cert.ocr.md")
    }),
  )

  it.live("accepts only well-formed page ranges", () =>
    Effect.sync(() => {
      expect(OcrDocumentTool.isPageRange("1-3")).toBe(true)
      expect(OcrDocumentTool.isPageRange("2,5")).toBe(true)
      expect(OcrDocumentTool.isPageRange(" 7 ")).toBe(true)
      expect(OcrDocumentTool.isPageRange("1-")).toBe(false)
      expect(OcrDocumentTool.isPageRange("5-2")).toBe(false)
      expect(OcrDocumentTool.isPageRange("one")).toBe(false)
      expect(OcrDocumentTool.isPageRange("1,,2")).toBe(true)
      expect(OcrDocumentTool.isPageRange("")).toBe(false)
    }),
  )

  it.live("sends at most two pages per request", () =>
    Effect.sync(() => {
      const pages = [1, 2, 3, 4, 5, 6].map((page) => ({ page }))
      expect(OcrDocumentTool.chunk(pages, 2)).toEqual([
        [{ page: 1 }, { page: 2 }],
        [{ page: 3 }, { page: 4 }],
        [{ page: 5 }, { page: 6 }],
      ])
      expect(OcrDocumentTool.chunk([pages[0]], 2)).toEqual([[{ page: 1 }]])
      expect(OcrDocumentTool.chunk([], 2)).toEqual([])
    }),
  )
})
