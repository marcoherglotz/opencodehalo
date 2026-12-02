export * as OcrDocumentTool from "./ocr-document.js"

import path from "path"
import { ToolFailure } from "@opencode/ai/effect"
import type { Document, Entry } from "@opencode/schema/config"
import type { ImageFile } from "@opencode/schema/generate"
import { Identifier } from "@opencode/schema/identifier"
import type { Context } from "@opencode/plugin/effect/plugin"
import { Global } from "@opencode/util/global"
import { AppProcess } from "@opencode/util/process"
import { Duration, Effect, Schema, Stream } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { ChildProcess } from "effect/process"
import { toolFailure } from "../runtime.js"
import { collectBoundedResponseBody } from "../http-body.js"
import { Config } from "../../config.js"
import { ConfigEntryObserver } from "../../config/plugin/entry-observer.js"
import { Environment } from "../../environment/index.js"
import { FileAccess } from "../../file-access.js"
import { Generate } from "../../generate.js"
import { Mime } from "../../mime.js"
import { Model } from "../../model.js"
import { Permission } from "../../permission.js"
import { SessionSchema } from "../../session/schema.js"

export const name = "ocr_document"

/** Same ceiling the read tool puts on any single file it ingests, PDFs included. */
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024
/** Pages one call reads. More would be a wall of text the agent asked for page by page anyway. */
export const MAX_PAGES_PER_CALL = 6
/**
 * Images per request. OvisOCR3 answers for at most two, and a smaller batch never breaks a vision
 * model, so the same number is used for every model this tool can be pointed at.
 */
const IMAGES_PER_REQUEST = 2
/** Longest side of a rendered page: 2880 px is where the model's input window ends. */
const MAX_IMAGE_SIDE = 2880
const DEFAULT_DPI = 200
const DOWNLOAD_TIMEOUT = Duration.seconds(30)
const RENDER_TIMEOUT = Duration.minutes(2)
const CALL_TIMEOUT = Duration.minutes(10)
/** A page image no larger than what the read tool would still attach to a message. */
const MAX_PAGE_BYTES = 8 * 1024 * 1024

/** The task the model card ships as `prompts/document_markdown.txt`, used unless `prompt` says otherwise. */
export const DOCUMENT_MARKDOWN =
  'Extract all readable content from the image in natural human reading order and output the result as a single Markdown document. For charts or images, represent them using an HTML image tag: <img src="images/bbox_{left}_{top}_{right}_{bottom}.jpg" />, where left, top, right, bottom are bounding box coordinates scaled to [0, 1000). Format formulas as LaTeX. Format tables as HTML: <table>...</table>. Transcribe all other text as standard Markdown. Preserve the original text without translation or paraphrasing.'

/**
 * Renders the wanted pages of a PDF to PNG and prints them as JSON.
 *
 * PyMuPDF is the rasterizer because hosts without `mutool` or `pdftoppm` still have it, and
 * `pymupdf` is its current module name — `fitz` is the deprecated alias older installs ship. The
 * page count comes back with the pages, so a caller can tell "pages 1-6 of 40" from a full read.
 */
const RENDER_SCRIPT = `
import json, pathlib, sys
try:
    import pymupdf
except ImportError:
    import fitz as pymupdf
source, out, pages, dpi, cap = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]), int(sys.argv[5])
doc = pymupdf.open(source)
if pages:
    wanted = [
        number
        for part in pages.split(",")
        for number in range(int(part.split("-")[0]), int(part.split("-")[-1]) + 1)
    ]
else:
    wanted = list(range(1, min(doc.page_count, cap) + 1))
directory = pathlib.Path(out)
directory.mkdir(parents=True, exist_ok=True)
rendered = []
for number in wanted:
    if number < 1 or number > doc.page_count:
        raise SystemExit("page %d is not in this document (1-%d)" % (number, doc.page_count))
    page = doc[number - 1]
    zoom = min(dpi / 72, MAX_SIDE / max(page.rect.width, page.rect.height))
    image = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
    file = directory / ("page-%d.png" % number)
    image.save(file)
    rendered.append({"page": number, "file": file.name})
print(json.dumps({"page_count": doc.page_count, "pages": rendered}))
`

interface Rendered {
  readonly page_count: number
  readonly pages: readonly { readonly page: number; readonly file: string }[]
}

/** One page of the document: its number, and the image the model reads for it. */
interface Page {
  readonly page: number
  readonly image: ImageFile
}

export const description = [
  "Reads the text of a document — a PDF or an image — with a model that takes image input, and returns it as Markdown.",
  "Reach for it when reading the file gives nothing usable: scans, photos of documents, faxes, or PDFs whose text layer is scrambled, for example a table flattened into one word per line.",
  "A PDF is rendered to page images first. One call reads up to 6 pages; ask for the next range with `pages` to keep going.",
  "The Markdown comes back in the result and is also saved next to the document as <name>.ocr.md.",
  "For plain text, code, or a PDF with a clean text layer, use the read tool instead: it is exact and much cheaper.",
].join("\n")

export const Input = Schema.Struct({
  path: Schema.String.check(Schema.isMinLength(1)).annotate({
    description:
      "The document to read: a PDF or an image (PNG, JPEG, WebP, GIF), as a path relative to the session directory or absolute, or an http(s) URL.",
  }),
  pages: Schema.optionalKey(Schema.String).annotate({
    description:
      'Which PDF pages to read, as "1-3" or "2,5". Defaults to the first 6 pages; the result names the pages it covered, so ask for "7-12" to continue.',
  }),
  prompt: Schema.optionalKey(Schema.String).annotate({
    description:
      "What to extract, in place of the default task (transcribe the page as Markdown, tables as HTML, formulas as LaTeX, nothing translated). Ask instead for a field list, one table, a caption.",
  }),
  dpi: Schema.optionalKey(Schema.Number).annotate({
    description: `Render resolution for PDF pages. Defaults to ${DEFAULT_DPI}; the long side is capped at ${MAX_IMAGE_SIDE} px, the model's largest input.`,
  }),
  model: Schema.optionalKey(Schema.String).annotate({
    description:
      'NEVER set this unless the user explicitly asks for a particular model. The value is written as "providerID/modelID", or "providerID/modelID#variant" to include a variant. Look it up with the models tool using type: "chat", filtering to your own provider first.',
  }),
  output: Schema.optionalKey(Schema.String).annotate({
    description:
      "Where to save the Markdown, relative to the session directory or absolute. Defaults to <document>.ocr.md next to the document, or in the session's temp folder when the document is a URL.",
  }),
})

export const Output = Schema.String

type Input = Schema.Schema.Type<typeof Input>

export const Plugin = {
  id: "opencode.tool.ocr-document",
  effect: Effect.fn("OcrDocumentTool.Plugin")(function* (ctx: Context) {
    const access = yield* FileAccess.Service
    const environment = yield* Environment.Service
    const generate = yield* Generate.Service
    const global = yield* Global.Service
    const http = yield* HttpClient.HttpClient
    const config = yield* Config.Service
    const models = yield* Model.Service
    const permission = yield* Permission.Service
    const processes = yield* AppProcess.Service

    const resolveModel = Effect.fn("OcrDocumentTool.resolveModel")(function* (
      input: string | undefined,
      sessionID: SessionSchema.ID,
    ) {
      const available = (yield* models.available(["chat"])).filter(acceptsImages)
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
              "No model that reads images is available. Declare one in the provider config, or set experimental.ocr_document.model.",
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
          message: `Model "${ref.providerID}/${ref.id}" is not an available model that reads images. Use the models tool with type: "chat" to see what is available.`,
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

    /** The document's bytes, from disk or from a URL, with the same checks the read tool applies. */
    const readSource = Effect.fn("OcrDocumentTool.readSource")(function* (
      file: string,
      context: FileAccess.Invocation,
    ) {
      if (/^https?:\/\//i.test(file)) {
        // Downloads follow the same rule as the webfetch tool, so denying web access also covers documents.
        yield* permission.assert({
          action: "webfetch",
          resources: [file],
          save: Permission.site(file),
          metadata: { url: file },
          ...Permission.invocation(context),
        })
        const bytes = yield* Effect.gen(function* () {
          const response = yield* http
            .execute(HttpClientRequest.get(file))
            .pipe(Effect.flatMap(HttpClientResponse.filterStatusOk))
          return yield* collectBoundedResponseBody(
            response,
            MAX_DOCUMENT_BYTES,
            () => new ToolFailure({ message: `${file} is larger than 20 MiB.` }),
          )
        }).pipe(
          Effect.timeoutOrElse({
            duration: DOWNLOAD_TIMEOUT,
            orElse: () => Effect.fail(new ToolFailure({ message: `Timed out downloading ${file}.` })),
          }),
        )
        return { bytes, local: undefined satisfies string | undefined }
      }
      const target = yield* access.authorizeRead(file, context)
      const info = yield* target.environment.files
        .stat(target.absolute)
        .pipe(Effect.catchTag("Environment.NotFound", () => new ToolFailure({ message: `File not found: ${file}` })))
      if (info.size > MAX_DOCUMENT_BYTES) return yield* new ToolFailure({ message: `${file} is larger than 20 MiB.` })
      const bytes = (yield* target.environment.files.read(target.absolute)).bytes
      const local: string | undefined = target.absolute
      return { bytes, local }
    })

    /** Renders a PDF with the host's Python; the pages land as PNG files in `directory`. */
    const renderPdf = Effect.fn("OcrDocumentTool.renderPdf")(function* (
      source: string,
      directory: string,
      pages: string | undefined,
      dpi: number,
    ) {
      const python = process.env.OPENCODE_PYTHON ?? "python3"
      const script = RENDER_SCRIPT.replace("MAX_SIDE", String(MAX_IMAGE_SIDE))
      // The renderer writes into `directory` and the spawn runs inside it, so it must exist first.
      yield* environment.files.mkdir(directory)
      const result = yield* processes
        .run(
          ChildProcess.make(
            python,
            ["-c", script, source, directory, pages ?? "", String(dpi), String(MAX_PAGES_PER_CALL)],
            {
              cwd: directory,
              extendEnv: true,
              stdin: "ignore",
            },
          ),
          { timeout: RENDER_TIMEOUT, maxOutputBytes: 1024 * 1024 },
        )
        .pipe(
          Effect.mapError(
            (error) => new ToolFailure({ message: `${python} could not render ${source}: ${error.message}` }),
          ),
        )
      return yield* Effect.try({
        try: (): Rendered => JSON.parse(result.stdout.toString()),
        catch: () => new ToolFailure({ message: `${python} rendered ${source} without reporting its pages.` }),
      })
    })

    /** Reads one rendered page back, as the base64 image the model wants. */
    const pageImage = Effect.fn("OcrDocumentTool.pageImage")(function* (file: string, page: number) {
      const bytes = (yield* environment.files.read(file)).bytes
      if (bytes.length === 0 || bytes.length > MAX_PAGE_BYTES)
        return yield* new ToolFailure({
          message: `Rendered page ${page} is ${bytes.length} bytes, outside the 1..${MAX_PAGE_BYTES} range.`,
        })
      return {
        page,
        image: { data: Buffer.from(bytes).toString("base64"), mime: "image/png", name: `page-${page}.png` },
      }
    })

    const run = Effect.fn("OcrDocumentTool.run")(function* (input: Input, context: FileAccess.Invocation) {
      const resolved = yield* resolveModel(input.model, context.sessionID)
      const model = resolved.model
      const variant = resolved.variant
      const ref = `${model.providerID}/${model.id}${variant ? `#${variant}` : ""}`
      // Arguments are checked before anything is read or asked for, so a bad call costs nothing.
      if (input.pages !== undefined && !isPageRange(input.pages))
        return yield* new ToolFailure({ message: `\`pages\` must look like "1-3" or "2,5", got "${input.pages}".` })
      const directory = path.join(global.tmp, "ocr", context.sessionID, Identifier.create(false))
      const output = yield* access.resolve({
        path: input.output ?? defaultOutput(input.path, directory),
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

      const source = yield* readSource(input.path, context)
      const mime = Mime.detectMedia(source.bytes)
      if (!mime)
        return yield* new ToolFailure({
          message: `${input.path} is neither a PDF nor a PNG, JPEG, WebP or GIF image.`,
        })

      const pages: Page[] = []
      let covered: string
      let total: number | undefined
      if (mime === "application/pdf") {
        // A download has no path the renderer can open, so its bytes are written into the run folder first.
        const pdf = source.local ?? path.join(directory, `${stem(path.basename(input.path))}.pdf`)
        const rendered = yield* source.local
          ? renderPdf(pdf, directory, input.pages, input.dpi ?? DEFAULT_DPI)
          : environment.files
              .write(pdf, source.bytes)
              .pipe(Effect.andThen(renderPdf(pdf, directory, input.pages, input.dpi ?? DEFAULT_DPI)))
        for (const page of rendered.pages) pages.push(yield* pageImage(path.join(directory, page.file), page.page))
        total = rendered.page_count
        covered = pageRange(rendered.pages.map((page) => page.page))
      } else {
        if (input.pages !== undefined)
          return yield* new ToolFailure({ message: "`pages` only applies to PDFs; this document is a single image." })
        pages.push({
          page: 1,
          image: { data: Buffer.from(source.bytes).toString("base64"), mime, name: path.basename(input.path) },
        })
        covered = "1"
      }

      const groups = chunk(pages, IMAGES_PER_REQUEST)
      const label = (group: readonly Page[]) => `pages ${pageRange(group.map((page) => page.page))}`
      const answers = yield* Effect.forEach(groups, (group) =>
        generate
          .text({
            model: Model.Ref.make({ providerID: model.providerID, id: model.id, ...(variant ? { variant } : {}) }),
            prompt: input.prompt ?? DOCUMENT_MARKDOWN,
            images: group.map((page) => page.image),
            maxTokens: model.limit.output,
            temperature: 0,
          })
          .pipe(
            Effect.mapError(
              (error) => new ToolFailure({ message: `${ref} could not read ${label(group)}: ${error.message}` }),
            ),
            Effect.timeoutOrElse({
              duration: CALL_TIMEOUT,
              orElse: () =>
                Effect.fail(new ToolFailure({ message: `${ref} timed out after 10 minutes reading ${label(group)}.` })),
            }),
          ),
      )
      const markdown =
        groups.length === 1
          ? answers[0]
          : groups.map((group, index) => `## ${label(group)}\n\n${answers[index]}`).join("\n\n")
      yield* output.environment.files.write(output.absolute, Buffer.from(markdown, "utf-8"))

      const partial = total !== undefined && pages.length < total
      return {
        output: [
          `${output.absolute} · ${ref} · pages ${covered}${total === undefined ? "" : ` of ${total}`}${resolved.note ?? ""}`,
          ...(partial ? [`Read ${pages.length} of ${total} pages; ask for the rest with \`pages\`.`] : []),
          markdown,
        ].join("\n\n"),
        metadata: { path: output.absolute, model: ref, pages: covered },
      }
    })

    // On by default while any model that reads images exists; `experimental.ocr_document: false` turns it off.
    // Internal plugins are not re-run on config changes, so the tool transform is reloaded instead.
    const loaded = yield* ConfigEntryObserver.observe(config, ctx.event, ctx.tool.reload(), ocrDocument)
    const wanted = models.available(["chat"]).pipe(Effect.map((available) => available.some(acceptsImages)))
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
        if (!enabled || ocrDocument(loaded.entries) === false) return
        editor.add({
          name,
          options: { codemode: true },
          description,
          input: Input,
          output: Output,
          execute: (input, context) =>
            run(input, context).pipe(Effect.mapError(toolFailure("Unable to read document"))),
        })
      })
      .pipe(Effect.orDie)
  }),
}

/** Reads per field so a config that sets other experimental options doesn't hide this one. */
function ocrDocument(entries: readonly Entry[]) {
  return entries.findLast(
    (entry): entry is Document => entry.type === "document" && entry.info.experimental?.ocr_document !== undefined,
  )?.info.experimental?.ocr_document
}

function configuredModel(entries: readonly Entry[]) {
  const value = ocrDocument(entries)
  return typeof value === "object" ? value.model : undefined
}

function acceptsImages(model: Model.Info) {
  return model.capabilities.input.some((item) => item.startsWith("image"))
}

/** `cert.pdf` and `scan.png` both become their stem, so the Markdown lands next to the source. */
function stem(file: string) {
  return file.slice(0, file.length - path.extname(file).length)
}

/** Where the Markdown goes when `output` is unset: beside the file, or in the run folder for a URL. */
export function defaultOutput(document: string, directory: string) {
  const name = `${stem(path.basename(document))}.ocr.md`
  // Keeping the document's own directory matters: a bare name would resolve to the session
  // directory instead, so an outside document would not get its Markdown next to it.
  return /^https?:\/\//i.test(document) ? path.join(directory, name) : path.join(path.dirname(document), name)
}

/** `[1,2,4]` → `"1-2,4"`: the pages a result says it covered. */
export function pageRange(pages: readonly number[]): string {
  return pages
    .reduce<number[][]>((runs, page) => {
      const run = runs.at(-1)
      if (run && page === run[1] + 1) run[1] = page
      else runs.push([page, page])
      return runs
    }, [])
    .map(([first, last]) => (first === last ? `${first}` : `${first}-${last}`))
    .join(",")
}

/** `"1-3, 7"` is a page range; `"1-"`, `"7,1-2"` and `"one"` are not. */
export function isPageRange(spec: string) {
  const parts = spec
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
  return (
    parts.length > 0 &&
    parts.every((part) => {
      const range = /^(\d+)-(\d+)$/.exec(part)
      if (range) return Number(range[1]) <= Number(range[2])
      return /^\d+$/.test(part)
    })
  )
}

/** Splits the pages into the batches a single request may carry. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, index * size + size),
  )
}
