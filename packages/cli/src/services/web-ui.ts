import { FSUtil } from "@opencode/util/fs-util"
import { Effect, FileSystem } from "effect"
import { HttpServerError, HttpServerRequest, HttpServerResponse } from "effect/http"
import { createHash } from "node:crypto"
import { load, type AssetMap, type BrotliMap } from "../app-assets"
import { createHaloColor, type HaloColor } from "./halo-color"

export const handler = Effect.fn("cli.web-ui.handler")(function* (options?: {
  readonly assets?: AssetMap
  readonly brotli?: BrotliMap
  readonly configDirectory?: string
}) {
  const fileSystem = yield* FileSystem.FileSystem
  const assets = options?.assets
    ? Effect.succeed({ files: options.assets, brotli: options.brotli })
    : yield* Effect.cached(load().pipe(Effect.provideService(FileSystem.FileSystem, fileSystem)))
  const halo = createHaloColor(fileSystem, options?.configDirectory)
  return <E, R>(api: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest
      const url = URL.parse(request.url, "http://localhost")
      // Serve the web shell before API authentication so a signed-out browser gets the app's sign-in screen.
      if (
        !url ||
        request.url.startsWith("//") ||
        url.pathname === "/api" ||
        url.pathname.startsWith("/api/") ||
        url.pathname.startsWith("/auth/") ||
        url.pathname === "/openapi.json"
      )
        return yield* api.pipe(
          Effect.catchIf(isRouteNotFound, () => Effect.succeed(HttpServerResponse.empty({ status: 404 }))),
        )
      return yield* Effect.all([assets, halo()], { concurrency: "unbounded" }).pipe(
        Effect.flatMap(([loaded, color]) => serveUI(request, url, loaded.files, loaded.brotli, color)),
      )
    })
})

function serveUI(
  request: HttpServerRequest.HttpServerRequest,
  url: URL,
  assets: AssetMap,
  brotli: BrotliMap | undefined,
  color: HaloColor,
) {
  const key = url.pathname.replace(/^\//, "")
  const haloKey = haloScoped(key, color)
  // A browser that takes brotli gets the embedded bytes as they are, so the server decompresses nothing. The HTML stays
  // decoded, because its CSP hashes the inline theme script.
  const encoded =
    key !== "index.html" && acceptsBrotli(request.headers["accept-encoding"])
      ? (brotli?.[haloKey] ?? brotli?.[key])
      : undefined
  const requested = encoded ?? assets[haloKey] ?? assets[key]
  if ((key.startsWith("_assets/") || key.startsWith("icons/")) && requested === undefined)
    return Effect.succeed(HttpServerResponse.empty({ status: 404, headers: { "cache-control": "no-store" } }))
  const name = requested !== undefined ? key : "index.html"
  const file = requested ?? assets["index.html"]
  if (file === undefined) return Effect.succeed(HttpServerResponse.empty({ status: 404 }))
  if (request.method !== "GET" && request.method !== "HEAD")
    return Effect.succeed(HttpServerResponse.empty({ status: 405 }))
  const html = name === "index.html"
  const htmlText = html ? injectHalo(typeof file === "string" ? file : Buffer.from(file).toString(), color) : undefined
  const body = htmlText ?? file
  // Icons revalidate so a halo color change reaches open browsers on the next request instead of
  // hiding behind a year of immutable caching.
  const revalidate = html || name === "sw.js" || name === "registerSW.js" || isHaloIcon(name)
  const headers = {
    "content-type": FSUtil.mimeType(name),
    "cache-control": revalidate ? "no-cache" : "public, max-age=31536000, immutable",
    "content-security-policy": htmlText !== undefined ? cspForHtml(htmlText) : csp(),
    "x-content-type-options": "nosniff",
    ...(!html && brotli?.[name] !== undefined ? { vary: "accept-encoding" } : {}),
    ...(encoded ? { "content-encoding": "br" } : {}),
  }
  return Effect.succeed(
    request.method === "HEAD"
      ? HttpServerResponse.empty({ status: 200, headers })
      : HttpServerResponse.raw(body, { headers, contentType: headers["content-type"] }),
  )
}

// The HTML always references the plain icon URLs; the configured color picks the variant embedded
// beside them. The plain assets stay the fallback for builds without generated color directories.
function haloScoped(key: string, color: HaloColor) {
  const match = key.match(/^icons\/([^/]+)\/(favicon\.ico|apple-touch-icon\.png|web-app-manifest-\d+x\d+\.png)$/)
  if (match === null || color === "red") return key
  return `icons/${match[1]}/${color}/${match[2]}`
}

function isHaloIcon(key: string) {
  return /^icons\/[^/]+\/(favicon\.ico|apple-touch-icon\.png|web-app-manifest-\d+x\d+\.png)$/.test(key)
}

// The color attribute is injected server-side so the first paint carries the instance's brand color
// before any app script runs; only the <html> tag changes, so the CSP hash of the inline theme
// script is untouched.
function injectHalo(html: string, color: HaloColor) {
  return html.replace("<html ", `<html data-halo-color="${color}" `)
}

function acceptsBrotli(header: string | undefined) {
  return (header ?? "").split(",").some((entry) => {
    const parts = entry.split(";").map((part) => part.trim().toLowerCase())
    return parts[0] === "br" && !parts.slice(1).some((part) => /^q=0(?:\.0*)?$/.test(part))
  })
}

function isRouteNotFound(error: unknown) {
  return error instanceof HttpServerError.HttpServerError && error.reason._tag === "RouteNotFound"
}

// qr-scanner decodes in a worker it creates from a blob: URL whenever the browser has no BarcodeDetector (Safari, desktop
// Chrome on Windows and Linux). Without worker-src that worker falls under script-src 'self' and never starts.
// Artifact previews render HTML and PDF files from blob: URLs; without frame-src and object-src they fall back to
// default-src 'self' and are blocked. On password-protected servers media elements cannot carry the Authorization
// header, so video and audio load through the authenticated API into blob: URLs and need media-src blob:.
function csp(hash = "") {
  // blob: is allowed for media because the local speech playback hands a Blob URL to an <audio> element.
  return `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'${hash ? ` 'sha256-${hash}'` : ""}; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src * data: blob:; worker-src 'self' blob:; frame-src 'self' blob:; object-src 'self' blob:`
}

function cspForHtml(body: string) {
  const match = body.match(
    /<script\b(?![^>]*\bsrc\s*=)[^>]*\bid=(["'])oc-theme-preload-script\1[^>]*>([\s\S]*?)<\/script>/i,
  )
  return csp(match ? createHash("sha256").update(match[2]).digest("base64") : "")
}

export * as WebUi from "./web-ui"
