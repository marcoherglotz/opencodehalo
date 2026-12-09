import { FSUtil } from "@opencode/util/fs-util"
import { Effect, FileSystem } from "effect"
import { HttpServerError, HttpServerRequest, HttpServerResponse } from "effect/http"
import { createHash } from "node:crypto"
import { parse } from "jsonc-parser"
import { load, type AssetMap, type BrotliMap } from "../app-assets"
import { OPENCODE_VERSION } from "../version"
import { createHaloAppearance, type HaloAppearance, type HaloColor } from "./halo-color"

export const handler = Effect.fn("cli.web-ui.handler")(function* (options?: {
  readonly assets?: AssetMap
  readonly brotli?: BrotliMap
  readonly configDirectory?: string
}) {
  const fileSystem = yield* FileSystem.FileSystem
  const assets = options?.assets
    ? Effect.succeed({ files: options.assets, brotli: options.brotli })
    : yield* Effect.cached(load().pipe(Effect.provideService(FileSystem.FileSystem, fileSystem)))
  const halo = createHaloAppearance(fileSystem, options?.configDirectory)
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
        Effect.flatMap(([loaded, appearance]) => serveUI(request, url, loaded.files, loaded.brotli, appearance)),
      )
    })
})

function serveUI(
  request: HttpServerRequest.HttpServerRequest,
  url: URL,
  assets: AssetMap,
  brotli: BrotliMap | undefined,
  appearance: HaloAppearance,
) {
  const key = url.pathname.replace(/^\//, "")
  // A browser that takes brotli gets the embedded bytes as they are, so the server decompresses nothing. The HTML stays
  // decoded, because its CSP hashes the inline theme script; the manifest stays decoded too, because its icon URLs
  // carry the halo color and recompressing here would corrupt the payload.
  const encoded =
    key !== "index.html" && key !== "site.webmanifest" && acceptsBrotli(request.headers["accept-encoding"])
      ? brotli?.[key]
      : undefined
  const requested = encoded ?? assets[key] ?? plainIconFallback(key, assets)
  if ((key.startsWith("_assets/") || key.startsWith("icons/")) && requested === undefined)
    return Effect.succeed(HttpServerResponse.empty({ status: 404, headers: { "cache-control": "no-store" } }))
  const name = requested !== undefined ? key : "index.html"
  const file = requested ?? assets["index.html"]
  if (file === undefined) return Effect.succeed(HttpServerResponse.empty({ status: 404 }))
  if (request.method !== "GET" && request.method !== "HEAD")
    return Effect.succeed(HttpServerResponse.empty({ status: 405 }))
  const html = name === "index.html"
  const manifest = name === "site.webmanifest"
  const text = html || manifest ? (typeof file === "string" ? file : Buffer.from(file).toString()) : undefined
  const body = html
    ? colorizeIcons(injectHalo(text!, appearance), appearance.color)
    : manifest
      ? renameApp(colorizeIcons(text!, appearance.color), appearance.name)
      : file
  // Icons and the manifest revalidate so a halo color change reaches open browsers on the next request
  // instead of hiding behind a year of immutable caching.
  const revalidate = html || manifest || name === "sw.js" || name === "registerSW.js" || isHaloIcon(name)
  const headers = {
    "content-type": FSUtil.mimeType(name),
    "cache-control": revalidate ? "no-cache" : "public, max-age=31536000, immutable",
    "content-security-policy": html ? cspForHtml(body as string) : csp(),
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

// The color attribute and the instance label are injected server-side so the first paint carries
// them before any app script runs; only the <html> tag and the static <title> change, so the CSP
// hash of the inline theme script is untouched. sanitizeName in halo-color.ts has already removed
// quotes and angle brackets from the label.
function injectHalo(html: string, appearance: HaloAppearance) {
  const attributes =
    appearance.name === undefined
      ? `data-halo-color="${appearance.color}"`
      : `data-halo-color="${appearance.color}" data-halo-name="${appearance.name}"`
  const injected = html.replace("<html ", `<html ${attributes} `)
  if (appearance.name === undefined) return injected
  return injected.replace(
    "<title data-sm>OpenCodeHalo</title>",
    `<title data-sm>OpenCodeHalo - ${appearance.name}</title>`,
  )
}

// Chrome names an installed PWA after the manifest name/short_name, so the label turns each fleet
// machine into a visibly distinct installed app. A manifest that does not parse stays untouched.
function renameApp(manifest: string, name: string | undefined) {
  if (name === undefined) return manifest
  const parsed = parse(manifest)
  if (parsed === null || parsed === undefined || typeof parsed !== "object") return manifest
  const branded = { ...parsed, name: `OpenCodeHalo - ${name}`, short_name: `OpenCodeHalo - ${name}` }
  return JSON.stringify(branded)
}

// Icon URLs in the HTML and the web manifest point into the color directory the generator emitted
// (icons/<channel>/<color>/<name>). Already-color-scoped paths never re-match, so the rewrite is
// idempotent, and a base path such as /opencode/ before /icons/ is preserved. The build stamp in
// the query makes every icon change a URL change: an installed PWA re-downloads its icons on the
// next app sync only when the manifest's icon URLs differ from the stored ones, so without the
// stamp a recolored or regenerated icon could stay stale in the install forever.
function colorizeIcons(text: string, color: HaloColor) {
  return text.replace(
    /(\/icons\/[^/]+)\/(favicon\.ico|apple-touch-icon\.png|web-app-manifest-\d+x\d+\.png)/g,
    (match, directory, name) =>
      `${match.includes(`/${color}/`) ? match : `${directory}/${color}/${name}`}?v=${OPENCODE_VERSION}`,
  )
}

// A color-scoped icon URL falls back to the plain asset when the build embeds no generated color
// directories (dev builds before the asset pipeline ran), so the favicon never 404s.
function plainIconFallback(key: string, assets: AssetMap) {
  const plain = key.replace(/^(icons\/[^/]+)\/[a-z]+\/([a-z0-9-]+\.(?:ico|png))$/, "$1/$2")
  return plain === key ? undefined : assets[plain]
}

function isHaloIcon(key: string) {
  return /^icons\/[^/]+\/([a-z]+\/)?(favicon\.ico|apple-touch-icon\.png|web-app-manifest-\d+x\d+\.png)$/.test(key)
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
