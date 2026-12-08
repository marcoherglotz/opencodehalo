import { chromium, expect, test, type Page } from "@playwright/test"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { createServer, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { once } from "node:events"
import { createHash } from "node:crypto"
import { join, extname, relative, sep } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import { build } from "vite"
import { onDemandAsset, serverMutatedDocuments, serviceWorker } from "../../vite.pwa"

type Site = {
  url: string
  deploy: (fault?: "failed" | "html" | "corrupt" | "mutated" | "blocked") => void
  legacy: () => void
  requests: string[]
  release: () => void
}

const fixture = test.extend<{ site: Site }, { builds: Record<string, Record<string, Buffer>> }>({
  builds: [
    async ({}, use) => {
      const directory = await mkdtemp(join(tmpdir(), "opencode-precache-"))
      const builds: Record<string, Record<string, Buffer>> = {}

      try {
        for (const version of ["old", "new"]) {
          const root = join(directory, version)
          const outDir = join(root, "dist")
          await mkdir(join(root, "public", "nested"), { recursive: true })
          await mkdir(join(root, "public", "icons", "prod", "red"), { recursive: true })
          await Promise.all(
            Object.entries({
              "index.html": `<html><head></head><body><h1>Loading</h1><label>Draft<textarea></textarea></label><button>Load lazy</button><output></output><script type="module" src="/main.js"></script></body></html>`,
              "main.js": `document.querySelector("h1").textContent = "${version}";
            document.querySelector("button").onclick = async () => {
              document.querySelector("output").textContent = await (await import("./lazy.js")).load()
            };`,
              "lazy.js": `export async function load() { return (await import("./nested.js")).value }`,
              "nested.js": `export const value = "${version} nested lazy loaded"`,
              "public/nested/data.json": JSON.stringify({ version }),
              "public/nested/font.woff2": `font-${version}`,
              "public/nested/module.wasm": Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]),
              // The brand documents the CLI server rewrites per instance, in the shapes it rewrites.
              "public/site.webmanifest": JSON.stringify({
                name: "OpenCodeHalo",
                icons: [{ src: "/icons/prod/favicon.ico", sizes: "48x48", type: "image/x-icon" }],
              }),
              "public/favicon.ico": Buffer.from(`${version} classic brand icon`),
              "public/icons/prod/red/favicon.ico": Buffer.from(`${version} red brand icon`),
              "public/large.bin": Buffer.alloc(2 * 1024 * 1024 + 1, version === "old" ? 1 : 2),
              "public/_headers": "/*\n  Cache-Control: no-cache",
              "public/_redirects": "/* /index.html 200",
            }).map(([path, contents]) => writeFile(join(root, path), contents)),
          )
          await build({
            configFile: false,
            root,
            logLevel: "silent",
            build: { outDir, assetsDir: "_assets", sourcemap: true },
            plugins: serviceWorker(outDir),
          })
          builds[version] = Object.fromEntries(
            await Promise.all(
              (await readdir(outDir, { recursive: true, withFileTypes: true }))
                .filter((entry) => entry.isFile())
                .map(async (entry) => {
                  const path = join(entry.parentPath, entry.name)

                  return ["/" + relative(outDir, path).split(sep).join("/"), await readFile(path)]
                }),
            ),
          )
        }

        await use(builds)
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    },
    { scope: "worker" },
  ],
  site: async ({ builds }, use) => {
    const state = { version: "old", fault: "", legacy: false }
    const requests: string[] = []
    const blocked: ServerResponse[] = []
    const release = () => blocked.splice(0).forEach((response) => response.end(builds.new["/large.bin"]))

    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost")
      const path = url.pathname
      requests.push(path)
      response.setHeader("cache-control", "no-store")

      if (path === "/observer.html")
        return void response.writeHead(200, { "content-type": "text/html" }).end("<title>Worker observer</title>")

      if (path === "/api/info")
        return void response
          .writeHead(200, { "content-type": "application/json" })
          .end(`{"version":"test","pid":1,"urls":["${url.origin}"],"paths":{"tmp":"/tmp/opencode"}}`)

      if (path === "/sw.js" && state.legacy && state.version === "old") {
        // Model the shipped worker's shared precache name and cache-first navigation behavior.
        const urls = Object.keys(builds.old).filter(
          (path) => path === "/index.html" || (path.startsWith("/_assets/") && path.endsWith(".js")),
        )

        response.setHeader("content-type", "text/javascript")

        return void response.end(`
          self.addEventListener("install", event => event.waitUntil(
            caches.open("workbox-precache-v2-" + self.registration.scope).then(cache => cache.addAll(${JSON.stringify(urls)}))
          ));
          self.addEventListener("fetch", event => event.respondWith(
            caches.match(event.request.mode === "navigate" ? "/index.html" : event.request)
              .then(response => response || fetch(event.request))
          ));
        `)
      }

      if (state.fault === "mutated" && (path === "/" || path === "/index.html" || path === "/site.webmanifest")) {
        // Model the CLI server rewriting the documents per instance: halo attributes on the HTML
        // tag, a renamed manifest with color-scoped icon URLs. These bytes can never match the
        // build-time integrity, so the documents must stay out of the precache.
        const html = path !== "/site.webmanifest"
        const body = (html ? builds[state.version]["/index.html"] : builds[state.version]["/site.webmanifest"]).toString()
        const mutated = html
          ? body.replace("<head>", '<head data-halo-color="red">')
          : body.replace("OpenCodeHalo", "OpenCodeHalo - L9").replace("/icons/prod/", "/icons/prod/red/")

        return void response.writeHead(200, { "content-type": html ? "text/html" : "application/manifest+json" }).end(mutated)
      }

      if (path === "/large.bin" && state.fault && state.fault !== "mutated") {
        if (state.fault === "blocked") return void blocked.push(response)

        if (state.fault === "failed") return void response.writeHead(503).end("Unavailable")

        if (state.fault === "html")
          return void response.writeHead(200, { "content-type": "text/html" }).end("<html>Wrong fallback</html>")

        return void response.end("Incorrect bytes with a successful status")
      }

      const file = builds[state.version][path]

      const types = new Map([
        [".js", "text/javascript"],
        [".html", "text/html"],
        [".json", "application/json"],
        [".wasm", "application/wasm"],
      ])

      response.setHeader("content-type", types.get(extname(path)) ?? "application/octet-stream")

      if (file) return void response.end(file)

      if (extname(path)) return void response.writeHead(404).end("Not found")
      response.setHeader("content-type", "text/html")
      response.end(builds[state.version]["/index.html"])
    })

    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    // SAFETY: a server listening on a host and port reports an AddressInfo; only pipe servers report a string.
    const address = server.address() as AddressInfo

    try {
      await use({
        url: `http://127.0.0.1:${address.port}`,
        deploy: (fault = undefined) => {
          state.version = "new"
          state.fault = fault ?? ""
        },
        legacy: () => {
          state.legacy = true
        },
        requests,
        release,
      })
    } finally {
      release()
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  },
})

async function install(page: Page, url: string) {
  await page.goto(url)
  await expect(page.getByRole("heading")).toHaveText("old")
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js")
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe("activated")
  await expect(page.getByRole("heading")).toHaveText("old")
}

async function update(page: Page) {
  return page.evaluateHandle(async () => {
    const registration = await navigator.serviceWorker.getRegistration()

    if (!registration) throw new Error("Missing installed worker")

    const found = new Promise<ServiceWorker>((resolve) =>
      registration.addEventListener(
        "updatefound",
        () => {
          if (!registration.installing) throw new Error("Missing installing worker")
          resolve(registration.installing)
        },
        { once: true },
      ),
    )

    await registration.update()

    return found
  })
}

async function waiting(page: Page) {
  await expect
    .poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state))
    .toBe("installed")
}

async function precached(page: Page) {
  return page.evaluate(async () =>
    (
      await Promise.all(
        (await caches.keys()).map(async (name) =>
          (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname),
        ),
      )
    )
      .flat()
      .sort(),
  )
}

fixture(
  "sends every navigation to the server and serves precached lazy chunks offline",
  async ({ page, context, site }) => {
    await install(page, site.url)
    // Without a navigation fallback an uncached route cannot load offline: the app is server-bound,
    // so an offline shell is not a contract. Precached assets still serve the running tab offline.
    await context.setOffline(true)
    expect(await page.goto(`${site.url}/workspace/never-visited`).catch(() => null)).toBeNull()
    await context.setOffline(false)
    await page.goto(`${site.url}/workspace/never-visited`)
    await expect(page.getByRole("heading")).toHaveText("old")
    await context.setOffline(true)
    await page.getByRole("button", { name: "Load lazy" }).click()
    await expect(page.getByRole("status")).toHaveText("old nested lazy loaded")
  },
)

fixture(
  "precaches public files of every type and size, excluding deployment metadata and source maps",
  async ({ page, site, builds, context }) => {
    for (const output of Object.values(builds)) {
      expect(output["/sw.js.map"]).toBeUndefined()
      expect(Object.keys(output).some((path) => path.startsWith("/_assets/") && path.endsWith(".map"))).toBe(true)
    }

    await install(page, site.url)
    // The documents the CLI server rewrites per instance stay out of the precache, so their live
    // bytes always win; the static build files are precached with integrity as before.
    const cached = await precached(page)
    expect(cached).not.toContain("/index.html")
    expect(cached).not.toContain("/site.webmanifest")
    expect(cached).not.toContain("/favicon.ico")
    expect(cached).not.toContain("/icons/prod/red/favicon.ico")
    const files = ["/nested/data.json", "/nested/font.woff2", "/nested/module.wasm", "/large.bin"]
    await context.setOffline(true)

    for (const path of files) {
      const digest = await page.evaluate(
        async (path) =>
          Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await (await fetch(path)).arrayBuffer()))),
        path,
      )

      expect(Buffer.from(digest)).toEqual(createHash("sha256").update(builds.old[path]).digest())
    }

    expect(site.requests).not.toContain("/_headers")
    expect(site.requests).not.toContain("/_redirects")
    expect(site.requests.filter((path) => path.endsWith(".map"))).toEqual([])
  },
)

fixture(
  "keeps drafts and removed old lazy chunks until every controlled tab closes",
  async ({ page, context, site, builds }) => {
    await install(page, site.url)
    const second = await context.newPage()
    await second.goto(site.url)
    await expect(second.getByRole("heading")).toHaveText("old")
    await second.getByLabel("Draft").fill("Keep this unsent prompt")

    site.deploy()
    const created = context.waitForEvent("serviceworker")
    const worker = await update(page)
    const replacement = await created
    await waiting(page)
    expect(await worker.evaluate((worker) => worker.state)).toBe("installed")
    await expect(second.getByLabel("Draft")).toHaveValue("Keep this unsent prompt")
    await page.close()
    await waiting(second)
    await expect(second.getByRole("heading")).toHaveText("old")
    await expect(second.getByLabel("Draft")).toHaveValue("Keep this unsent prompt")

    const removed = Object.keys(builds.old).find((path) => path.includes("/nested-") && path.endsWith(".js"))
    expect(removed).toBeDefined()
    expect((await second.request.get(`${site.url}${removed}`)).status()).toBe(404)
    await second.getByRole("button", { name: "Load lazy" }).click()
    await expect(second.getByRole("status")).toHaveText("old nested lazy loaded")
    await expect(second.getByLabel("Draft")).toHaveValue("Keep this unsent prompt")
    await second.close()

    await expect
      .poll(() =>
        replacement.evaluate(() => {
          // This runs in the service worker, whose global scope holds its registration.
          const registration =
            "registration" in self && self.registration instanceof ServiceWorkerRegistration
              ? self.registration
              : undefined

          return { waiting: !!registration?.waiting, active: registration?.active?.state }
        }),
      )
      .toEqual({ waiting: false, active: "activated" })
    // Navigations reach the server, so the reopened tab gets its HTML there; the offline lazy load
    // below proves the new worker's precache is what serves the new build's chunks.
    const observer = await context.newPage()
    await observer.goto(`${site.url}/workspace/reopened`)
    await expect(observer.getByRole("heading")).toHaveText("new")
    await context.setOffline(true)
    await observer.getByRole("button", { name: "Load lazy" }).click()
    await expect(observer.getByRole("status")).toHaveText("new nested lazy loaded")
  },
)

for (const fault of ["failed", "html", "corrupt"] as const) {
  fixture(`retains the old complete build when a precache download is ${fault}`, async ({ page, site }) => {
    await install(page, site.url)
    await page.getByLabel("Draft").fill("Still editing")
    site.deploy(fault)
    const worker = await update(page)
    await expect.poll(() => worker.evaluate((worker) => worker.state)).toBe("redundant")
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting)).toBeNull()
    await expect(page.getByLabel("Draft")).toHaveValue("Still editing")
    // The old worker stays active, so the running tab keeps its complete old build from the precache.
    expect(
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state),
    ).toBe("activated")
    await page.getByRole("button", { name: "Load lazy" }).click()
    await expect(page.getByRole("status")).toHaveText("old nested lazy loaded")
  })
}

fixture("keeps the old worker active while a precache download is blocked", async ({ page, context, site }) => {
  await install(page, site.url)
  site.requests.length = 0
  site.deploy("blocked")
  const worker = await update(page)
  await expect.poll(() => site.requests.includes("/large.bin")).toBe(true)
  expect(await worker.evaluate((worker) => worker.state)).toBe("installing")
  // Navigations reach the server, so a second tab already gets the new build's HTML while the new
  // worker is still installing; the old worker keeps its own tab on the old build until it closes.
  const second = await context.newPage()
  await second.goto(`${site.url}/workspace/during-install`)
  await expect(second.getByRole("heading")).toHaveText("new")
  site.release()
  await waiting(page)
  await expect(page.getByRole("heading")).toHaveText("old")
})

fixture(
  "installs completely when the server rewrites the HTML and the manifest",
  async ({ page, site }) => {
    await install(page, site.url)
    site.deploy("mutated")
    const worker = await update(page)
    // The rewritten documents are not precached, so their build-time integrity cannot abort the
    // install and leave the old worker stuck forever: the new worker reaches "installed" and waits.
    await waiting(page)
    expect(await worker.evaluate((worker) => worker.state)).toBe("installed")
    await page.reload()
    await expect(page.getByRole("heading")).toHaveText("new")
    expect(await page.content()).toContain('data-halo-color="red"')
    const manifest = await page.evaluate(async () => await (await fetch("/site.webmanifest")).json())
    expect(manifest.name).toBe("OpenCodeHalo - L9")
    expect(manifest.icons[0].src).toBe("/icons/prod/red/favicon.ico")
  },
)

fixture("upgrades the legacy shared precache only after old tabs close", async ({ page, context, site, builds }) => {
  site.legacy()
  const observer = await context.newPage()
  await observer.goto(`${site.url}/observer.html`)
  await install(page, site.url)
  await page.getByLabel("Draft").fill("Legacy unsent prompt")
  // A stale runtime-cache HTML response must not contaminate the new generated precache.
  const entry = Object.keys(builds.new).find((path) => path.includes("/index-") && path.endsWith(".js"))
  expect(entry).toBeDefined()
  await page.evaluate(async (entry) => {
    await (
      await caches.open("opencode-assets")
    ).put(entry!, new Response("<html>stale fallback</html>", { headers: { "content-type": "text/html" } }))
  }, entry)
  site.deploy()
  await update(page)
  await waiting(page)
  await expect(page.getByLabel("Draft")).toHaveValue("Legacy unsent prompt")
  await page.getByRole("button", { name: "Load lazy" }).click()
  await expect(page.getByRole("status")).toHaveText("old nested lazy loaded")
  await page.close()
  await expect
    .poll(() => observer.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting))
    .toBe(false)
  // Navigations reach the server; the offline lazy load proves the new precache serves the new build.
  await observer.goto(`${site.url}/workspace/legacy-upgraded`)
  await expect(observer.getByRole("heading")).toHaveText("new")
  await context.setOffline(true)
  await observer.getByRole("button", { name: "Load lazy" }).click()
  await expect(observer.getByRole("status")).toHaveText("new nested lazy loaded")
})

fixture("does not substitute cached HTML for API or missing asset navigations", async ({ page, site }) => {
  await install(page, site.url)
  const api = await page.goto(`${site.url}/api/info`)
  expect(await api?.json()).toEqual({
    version: "test",
    pid: 1,
    urls: ["http://localhost"],
    paths: { tmp: "/tmp/opencode" },
  })
  expect(api?.fromServiceWorker()).toBe(false)
  const asset = await page.goto(`${site.url}/_assets/missing.js`)
  expect(asset?.status()).toBe(404)
  expect(await asset?.text()).toBe("Not found")
})

test("the production build precaches every deployable file except on-demand Office assets", async ({
  page,
  context,
}) => {
  const directory = new URL("../../dist/", import.meta.url)

  const deployable = (await readdir(directory, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => "/" + relative(fileURLToPath(directory), join(entry.parentPath, entry.name)).split(sep).join("/"))
    .filter((path) => !path.endsWith(".map") && !["/_headers", "/_redirects", "/sw.js"].includes(path))

  // Mirrors the serverMutatedDocuments globs in vite.pwa.ts; the exact-set assertion below fails
  // if the two ever drift.
  const serverMutated = (file: string) =>
    serverMutatedDocuments.some((glob) => file.startsWith(glob.replace(/\/?\*+$/, "")))
  const files = deployable.filter((path) => !onDemandAsset(path) && !serverMutated(path.slice(1)))

  expect(files.length).toBeGreaterThan(1)
  // The Office engines ship but load on demand, so a build without them would make this exclusion vacuous.
  expect(deployable.some((path) => path.endsWith(".wasm") && onDemandAsset(path))).toBe(true)
  // The build ships the documents the server rewrites, so their exclusion is not vacuous either.
  expect(deployable.some((path) => path === "/index.html" || path === "/site.webmanifest")).toBe(true)
  expect(deployable.some((path) => path.startsWith("/icons/"))).toBe(true)

  const server = createServer(async (request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname
    response.setHeader("cache-control", "no-store")

    if (path === "/probe.html")
      return void response.writeHead(200, { "content-type": "text/html" }).end("<title>Precache probe</title>")
    const bytes = await readFile(new URL(`.${path}`, directory)).catch(() => undefined)

    if (!bytes) return void response.writeHead(404).end("Not found")

    if (path.endsWith(".js")) response.setHeader("content-type", "text/javascript")

    if (path.endsWith(".html")) {
      response.setHeader("content-type", "text/html")
      // Inspect the real cached HTML without executing the app or contacting a backend.
      response.setHeader("content-security-policy", "default-src 'none'")
    }

    response.end(bytes)
  })

  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  // SAFETY: a server listening on a host and port reports an AddressInfo; only pipe servers report a string.
  const address = server.address() as AddressInfo
  const url = `http://127.0.0.1:${address.port}`

  try {
    await page.goto(`${url}/probe.html`)
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js")
      await navigator.serviceWorker.ready
    })
    // The page opened before registration is uncontrolled until it reloads into the active worker.
    await page.reload()

    const cached = await precached(page)

    expect(cached).toEqual(files.sort())
    // Offline, a precached static asset still serves; navigations go to the server and fail offline.
    await context.setOffline(true)
    const asset = files.find((path) => path.startsWith("/_assets/") && path.endsWith(".js"))
    expect(asset).toBeDefined()
    expect(await page.evaluate(async (asset) => (await fetch(asset)).ok, asset!)).toBe(true)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  }
})

test("the production build installs as an app behind an authenticating proxy", async () => {
  const directory = new URL("../../dist/", import.meta.url)

  const server = createServer(async (request, response) => {
    // Model a reverse proxy that rejects every request without the signed-in user's cookie.
    if (!request.headers.cookie?.includes("session=signed-in")) return void response.writeHead(401).end()
    const path = new URL(request.url ?? "/", "http://localhost").pathname
    const file = extname(path) ? path : "/index.html"
    const bytes = await readFile(new URL(`.${file}`, directory)).catch(() => undefined)

    if (!bytes) return void response.writeHead(404).end("Not found")

    // Check the real HTML without starting the app or its service worker.
    if (file === "/index.html")
      response.writeHead(200, { "content-type": "text/html", "content-security-policy": "script-src 'none'" })

    response.end(bytes)
  })

  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  // SAFETY: a server listening on a host and port reports an AddressInfo; only pipe servers report a string.
  const address = server.address() as AddressInfo
  const url = `http://127.0.0.1:${address.port}`
  // Chrome Headless Shell has no install checks and reports no errors for any page, and an incognito context always
  // reports one, so check in a persistent Chrome profile.
  const context = await chromium.launchPersistentContext("", { channel: "chromium" })

  try {
    await context.addCookies([{ name: "session", value: "signed-in", url }])
    const page = await context.newPage()
    await page.goto(url)
    const session = await context.newCDPSession(page)
    expect((await session.send("Page.getInstallabilityErrors")).installabilityErrors).toEqual([])
  } finally {
    await context.close()
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  }
})
