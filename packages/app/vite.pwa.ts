import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { VitePWA } from "vite-plugin-pwa"

// The Office previews' engines and fonts (about 52 MB) load only when an Office file opens, so they stay out of the
// precache. The app's own fonts stay in it: `assets/Inter.ttf` has no hyphenated name, and OpenMono is WOFF2.
const officeAsset =
  /(?:^|\/)(?:(?:docx_\w+|ooxml_opc|pptx_wasm|xlsx_wasm)_bg-[\w-]+\.wasm|residentEngineWorker-[\w-]+\.js|(?:Carlito|Caladea|LiberationSans|LiberationSerif|LiberationMono|NotoSansArabic|NotoNaskhArabic|NotoSansHebrew|Gelasio|ComicRelief|Inter|Roboto|SourceSans3|DMSans|DMSerifDisplay|OpenSans|Montserrat|Poppins|Oswald|Heebo)-[\w-]+\.ttf)$/

/** Whether a built file loads on demand instead of being precached. */
export function onDemandAsset(path: string) {
  return officeAsset.test(path)
}

// The CLI server rewrites these documents per instance: it injects the halo color and name into
// index.html, renames the app and colorizes the icon URLs in site.webmanifest, and serves the
// brand icons from the color directory the asset pipeline emitted. Their served bytes can never
// match the build-time integrity below, and one integrity mismatch aborts the whole precache
// install: the worker update bricks, and an installed worker keeps serving its stale brand
// forever. They always come from the network instead. Navigations therefore reach the server too
// (no navigateFallback): the app is server-bound, an offline shell is worthless, and the server
// answers every route, including the ones an old precached shell used to hijack.
export const serverMutatedDocuments = [
  "index.html",
  "site.webmanifest",
  "icons/**",
  "favicon*",
  "apple-touch-icon*",
  "web-app-manifest-*",
]

export function serviceWorker(directory: string) {
  return VitePWA({
    strategies: "generateSW",
    registerType: "prompt",
    injectRegister: false,
    manifest: false,
    workbox: {
      // vite-plugin-pwa defaults navigateFallback to index.html; keep it unset. The shell is no
      // longer precached, and a fallback naming a non-precached file makes the generated worker
      // throw non-precached-url while its script evaluates, so it could never install.
      navigateFallback: undefined,
      // Workbox runs after Sentry's upload and cleanup, so do not publish an unuploaded map.
      sourcemap: false,
      globDirectory: directory,
      // Brand freshness and self-healing beat the atomic-deploy protection here: that protection
      // never worked on this fork anyway (server-mutated docs broke integrity installs), assets
      // are content-hashed, and a single-operator LAN fleet tolerates one reload after a deploy.
      // A tab mid-session may 404 a lazy chunk until it reloads - the accepted trade-off.
      clientsClaim: true,
      skipWaiting: true,
      inlineWorkboxRuntime: true,
      // Include lazy chunks and non-JS dependencies, not just the startup bundle.
      globPatterns: ["**/*"],
      globIgnores: ["**/*.map", "_headers", "_redirects", ...serverMutatedDocuments],
      maximumFileSizeToCacheInBytes: Number.MAX_SAFE_INTEGER,
      manifestTransforms: [
        async (entries) => ({
          manifest: await Promise.all(
            entries
              .filter((entry) => !onDemandAsset(entry.url))
              .map(async (entry) => ({
              ...entry,
              // A revision labels a cache entry; integrity rejects mixed deployments of the
              // static build. The server-mutated documents are excluded above, because their
              // served bytes differ from these bytes on every response.
              integrity: `sha256-${createHash("sha256")
                .update(await readFile(resolve(directory, entry.url)))
                .digest("base64")}`,
            })),
          ),
          warnings: [],
        }),
      ],
    },
  })
}
