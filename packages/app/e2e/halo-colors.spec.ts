import { expect, test, type APIRequestContext, type APIResponse, type Page } from "@playwright/test"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"

/**
 * Acceptance suite for the selectable Halo brand color (docs/halo-colors-plan.md, WP-Q2).
 *
 * Runs against a LIVE instance (HALO_BASE_URL), not the mock harness: the contract under test is
 * the server's config API, its pre-paint HTML substitution, the served favicon bytes and the
 * deployed frontend's palette wiring. Set HALO_BASE_URL / HALO_USER / HALO_PASS (basic auth) to
 * run it; without HALO_BASE_URL the whole file skips so the mock-harness e2e run stays green.
 *
 * Gating: until the feature binary is swapped in, HALO_FEATURE_DEPLOYED stays unset. Then only the
 * read-only red baseline runs (red is today's hard-coded look, so its assertions hold in both
 * generations); everything that writes the config (PATCH /api/experimental/config) or needs the
 * new markup is skipped. With HALO_FEATURE_DEPLOYED=1 the full 8-color matrix runs.
 *
 * The tests share one server-side config, so they run serially; each color test sets its own color
 * first, and the tail test restores the color found on entry. Service workers are blocked by the
 * shared playwright.config.ts, so nothing here reads a cached icon.
 *
 * The halo.name block (instance label in title/manifest) additionally needs HALO_INSTANCE_NAME: the
 * name the instance is configured with. Without it that block skips and the color suite is intact.
 */

// Contract: plan §1, frozen. The ids and the 3-stop structure are frozen; the hexes are the source
// of truth, hardcoded here on purpose: the suite must not read the palette from the code it audits.
const PALETTE = {
  red: { top: "#ff5400", mid: "#d90429", bottom: "#660708" },
  blue: { top: "#38a1ff", mid: "#0b5fd0", bottom: "#071f4d" },
  green: { top: "#3fd97f", mid: "#12a150", bottom: "#053d26" },
  white: { top: "#ffffff", mid: "#d3dae3", bottom: "#7a8494" },
  yellow: { top: "#ffe14d", mid: "#f5b301", bottom: "#7a5200" },
  cyan: { top: "#53e6f0", mid: "#06a7c4", bottom: "#0a4a5c" },
  magenta: { top: "#ff6ad5", mid: "#d6008c", bottom: "#4a0536" },
  violet: { top: "#a78bfa", mid: "#7c3aed", bottom: "#2e1065" },
} as const

const COLOR_IDS = Object.keys(PALETTE) as (keyof typeof PALETTE)[]
const RED = PALETTE.red

// The four served icon names and the repo files that back them today (pre-feature, flat channel
// dir). vite.icons.ts emits exactly this mapping; after the feature the same names live in
// packages/desktop/icons/<channel>/<color>/<name> (plan §3.3).
const FLAT_REPO_SOURCE: Record<string, string> = {
  "favicon.ico": "icon.ico",
  "apple-touch-icon.png": "ios/AppIcon-60x60@3x.png",
  "web-app-manifest-192x192.png": "android/mipmap-xxxhdpi/ic_launcher.png",
  "web-app-manifest-512x512.png": "icon.png",
}

// Frozen 2026-12-08: sha256 of today's pre-feature favicon set (the dev and prod channels are
// byte-identical). The red regression must keep serving exactly these bytes ("red is
// byte-identical to today", plan §5).
const PRE_FEATURE_SHA256 = {
  "favicon.ico": "be5fdb76f27859260b386b59e2a5a9a1e67f583bbc65d69e87140304400dca27",
  "apple-touch-icon.png": "f967b7d566c51cdebf797debb6dd3aafaaeae1123227cc7a6b550d510c81f5db",
  "web-app-manifest-192x192.png": "1bd8682bf7da587dc271841c3d5c765d0fe08ee57bd0f099f588bc6eceeedf65",
  "web-app-manifest-512x512.png": "182441be899f00abfe5b6bc1d3429c8863729d4af93c38bfce68aa51492a5d76",
} as const

const base = process.env.HALO_BASE_URL?.replace(/\/$/, "") ?? ""
const user = process.env.HALO_USER ?? "opencode"
const pass = process.env.HALO_PASS ?? ""
const deployed = process.env.HALO_FEATURE_DEPLOYED === "1"
// The instance label the running instance is configured with (halo.name); the halo.name block
// skips without it. Empty/absent halo.name means the feature is off, so the block only makes
// sense against an instance that actually carries a name.
const instanceName = process.env.HALO_INSTANCE_NAME ?? ""
const repoRoot = path.resolve(import.meta.dirname, "../../..")

test.skip(!base, "live-instance suite: set HALO_BASE_URL (plus HALO_USER / HALO_PASS) to run")

// One shared server-side config: the color tests must not race each other.
test.describe.configure({ mode: "serial" })

// The suite asserts English source copy (row titles, tab names); pin the locale so a German
// browser profile does not hide the contract behind a translation.
test.use({ locale: "en-US" })

const credential = () => Buffer.from(`${user}:${pass}`).toString("base64")
const authHeaders = () => ({ authorization: `Basic ${credential()}` })

// The app authenticates a fresh browser through ?auth_token=base64(user:pass); entry.tsx strips it
// from the URL after boot, so every load that needs the signed-in app re-passes it.
function authedUrl(pathname: string) {
  const url = new URL(base + pathname)
  url.searchParams.set("auth_token", credential())
  return url.toString()
}

function sha256(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex")
}

function hexToRgb(hex: string) {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

async function rawHtml(request: APIRequestContext) {
  return (await request.get(`${base}/`, { headers: authHeaders() })).text()
}

function servedTitle(html: string) {
  return /<title[^>]*>([^<]*)<\/title>/.exec(html)?.[1]
}

// The hrefs a browser actually follows: <link rel=icon>, <link rel=apple-touch-icon>,
// <link rel=manifest>. Pre-feature they are the flat /icons/<channel>/ set; after the feature the
// favicon and apple-touch hrefs point into the color dir while the manifest URL stays stable.
function iconHrefs(html: string) {
  const href = (rel: string) => {
    const tag = new RegExp(`<link[^>]*rel=["']?${rel}["']?[^>]*>`, "i").exec(html)?.[0]
    return tag ? /href=["']([^"']+)["']/.exec(tag)?.[1] : undefined
  }
  return { favicon: href("icon"), appleTouch: href("apple-touch-icon"), manifest: href("manifest") }
}

function absoluteUrl(href: string) {
  return new URL(href, base).toString()
}

function servedName(url: string) {
  return new URL(url, base).pathname.split("/").pop()!
}

function repoAssetFile(channel: string, color: keyof typeof PALETTE, name: string) {
  const rel = deployed ? `${color}/${name}` : FLAT_REPO_SOURCE[name]
  return path.join(repoRoot, "packages/desktop/icons", channel, rel)
}

// The channel the running binary embeds (the q9 service serves dev). Env wins, then the served
// href, then the brief's default.
function iconChannel(html: string) {
  const derived = /\/icons\/([^/]+)\/(?:[a-z]+\/)?favicon\.ico/.exec(html)?.[1]
  return process.env.HALO_ICON_CHANNEL ?? derived ?? "prod"
}

// Pre-feature the manifest and the icon set were served with `max-age=31536000, immutable`, so a
// browser that cached them there kept the stale copy for a year without revalidating - which is
// what killed the PWA install offer after the color deploy. Color-dir assets and the manifest must
// therefore always revalidate. (APIResponse exposes headers() as a plain map; there is no
// headerValue() on it in the pinned Playwright 1.60.0.)
function expectRevalidate(response: APIResponse) {
  const cacheControl = response.headers()["cache-control"] ?? ""
  expect(cacheControl, "manifest and halo icons must revalidate").toContain("no-cache")
}

async function assetSha256(request: APIRequestContext, url: string) {
  const response = await request.get(url, { headers: authHeaders() })
  expect(response.status(), `${servedName(url)} is served`).toBe(200)
  expectRevalidate(response)
  return sha256(Buffer.from(await response.body()))
}

async function manifestIconUrls(request: APIRequestContext, manifestHref: string) {
  const response = await request.get(absoluteUrl(manifestHref), { headers: authHeaders() })
  expect(response.status()).toBe(200)
  expectRevalidate(response)
  const manifest = await response.json()
  return (manifest.icons as { src: string }[]).map((icon) => absoluteUrl(icon.src))
}

// GET /api/config returns documents lowest→highest priority; the effective halo.color is the one
// written into the highest-precedence global config document (plan §3.1).
function effectiveColor(entries: { type: string; info?: { halo?: { color?: string } } }[]) {
  for (const entry of [...entries].reverse()) {
    if (entry.type === "document" && entry.info?.halo?.color) return entry.info.halo.color
  }
  return undefined
}

async function setConfigColor(request: APIRequestContext, color: string) {
  const response = await request.patch(`${base}/api/experimental/config`, {
    headers: { ...authHeaders(), "content-type": "application/json" },
    data: { halo: { color } },
  })
  expect(response.status(), `PATCH halo.color=${color}`).toBe(204)
}

async function configColor(request: APIRequestContext) {
  const response = await request.get(`${base}/api/config`, { headers: authHeaders() })
  expect(response.status()).toBe(200)
  return effectiveColor(await response.json())
}

// PATCH answers 204 before the async config reload (PubSub, observed < 300 ms) reflects the write
// in GET; the served HTML reflects immediately because it reads the config file directly. Poll the
// read instead of racing it - the same eventual consistency the shell setting has.
async function expectConfigColor(request: APIRequestContext, color: string) {
  await expect.poll(() => configColor(request), { timeout: 5_000 }).toBe(color)
}

// halo.name lives in the same config section as halo.color and follows the same precedence scan.
// An empty string is the contract's "off" value, so it is a real value here, not a miss.
function effectiveName(entries: { type: string; info?: { halo?: { name?: string } } }[]) {
  for (const entry of [...entries].reverse()) {
    if (entry.type === "document" && entry.info?.halo?.name !== undefined) return entry.info.halo.name
  }
  return undefined
}

async function configName(request: APIRequestContext) {
  const response = await request.get(`${base}/api/config`, { headers: authHeaders() })
  expect(response.status()).toBe(200)
  return effectiveName(await response.json())
}

async function setConfigName(request: APIRequestContext, name: string) {
  const response = await request.patch(`${base}/api/experimental/config`, {
    headers: { ...authHeaders(), "content-type": "application/json" },
    data: { halo: { name } },
  })
  expect(response.status(), `PATCH halo.name=${name}`).toBe(204)
}

// Once the feature is deployed the instance may be configured to another color (q9 is slated blue);
// the red baseline must make red effective first. Pre-feature red is the only state and a config
// write is not available, so nothing to do.
async function ensureRed(request: APIRequestContext) {
  if (deployed) await setConfigColor(request, "red")
}

async function openNewSession(page: Page) {
  // The deployed build redirects a bare /new-session to Home; the draft view (hero wordmark) is
  // reached the way a user reaches it: the banner's New session button mints a draftId.
  await page.goto(authedUrl("/"), { waitUntil: "load" })
  await page.getByRole("button", { name: "New session", exact: true }).click()
  // The hero wordmark is the mount signal of the draft view and owns the fire gradient.
  // On a cold remote link (r9 over the tailnet) the draft view's lazy chunk can take well over
  // the default budget on the first load of a browser session; this wait is idempotent, so it
  // gets the room the download needs instead of flaking.
  await expect(page.locator("#wordmark-halo-fire stop").first()).toBeAttached({ timeout: 30_000 })
}

// getComputedStyle resolves stop-color whether the stop hard-codes a hex or reads var(--halo-fire-*).
async function wordmarkStopColors(page: Page) {
  const stops = await page
    .locator("#wordmark-halo-fire stop")
    .evaluateAll((els) => els.map((stop) => getComputedStyle(stop).stopColor))
  return stops.map((stop) => stop.toLowerCase())
}

// getComputedStyle normalizes hex colors, so #ffffff comes back as #fff; expand before comparing.
function expandHex(value: string) {
  const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(value)
  return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : value
}

async function fireVars(page: Page) {
  const vars = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement)
    return [
      style.getPropertyValue("--halo-fire-top").trim().toLowerCase(),
      style.getPropertyValue("--halo-fire-mid").trim().toLowerCase(),
      style.getPropertyValue("--halo-fire-bottom").trim().toLowerCase(),
    ]
  })
  return vars.map(expandHex)
}

// The Tetris egg only mounts during pointer gameplay (out of scope), so its gradient defs are
// asserted on the shipped artifact: the lazy chunk that defines #tetris-fire must carry the
// palette wiring. Per-color runtime resolution of the vars is proven by the :root assertion.
async function tetrisChunk(page: Page) {
  const scripts: string[] = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => name.endsWith(".js")),
  )
  for (const url of scripts) {
    const body = await page.evaluate((src) => fetch(src).then((r) => r.text()), url)
    if (body.includes("tetris-fire")) return body
  }
  throw new Error("no loaded script defines #tetris-fire; the new-session chunk did not load")
}

// The color tests share the suite's config; remember what the instance was set to on entry.
let originalColor: string | undefined
let originalName: string | undefined

test("capture the config color and name on entry", async ({ request }) => {
  test.skip(!deployed, "only the color-switching matrix needs the entry color")
  originalColor = (await configColor(request)) ?? "red"
  // Empty string and absent are the same "off" state in the contract; normalize to undefined.
  originalName = (await configName(request)) || undefined
})

test("red baseline: initial HTML carries the red color pre-paint (2-red)", async ({ request }) => {
  await ensureRed(request)
  const html = await rawHtml(request)
  const hrefs = iconHrefs(html)
  expect(hrefs.favicon, "favicon link in the initial HTML").toBeTruthy()
  expect(hrefs.appleTouch, "apple-touch-icon link in the initial HTML").toBeTruthy()
  expect(hrefs.manifest, "manifest link in the initial HTML").toBeTruthy()

  if (deployed) {
    expect(html).toContain('data-halo-color="red"')
    expect(hrefs.favicon).toContain("/red/")
    expect(hrefs.appleTouch).toContain("/red/")
    // Build stamp: every served icon URL must change when the build changes, so an installed PWA
    // sees a URL change on its next app sync and re-downloads instead of keeping stale bytes.
    expect(hrefs.favicon).toMatch(/[?&]v=\S+$/)
    expect(hrefs.appleTouch).toMatch(/[?&]v=\S+$/)
  } else {
    // Pre-feature the red look is hard-coded: no data attribute yet, flat channel icon dir.
    expect(html).not.toContain("data-halo-color")
    expect(hrefs.favicon).toMatch(/\/icons\/[^/]+\/favicon\.ico$/)
  }
})

test("red baseline: served favicon bytes match the red repo assets (3-red)", async ({ request }) => {
  await ensureRed(request)
  const html = await rawHtml(request)
  const channel = iconChannel(html)
  const hrefs = iconHrefs(html)
  const urls = [
    absoluteUrl(hrefs.favicon!),
    absoluteUrl(hrefs.appleTouch!),
    ...(await manifestIconUrls(request, hrefs.manifest!)),
  ]

  for (const url of urls) {
    const name = servedName(url)
    expect(await assetSha256(request, url), `${name} matches the red repo asset`).toBe(
      sha256(readFileSync(repoAssetFile(channel, "red", name))),
    )
  }

  if (deployed) {
    for (const url of await manifestIconUrls(request, hrefs.manifest!)) expect(url).toContain("/red/")
  }
})

test("red baseline: :root fire vars equal the red palette (4-red)", async ({ page, request }) => {
  await ensureRed(request)
  await openNewSession(page)
  const vars = await fireVars(page)

  if (deployed) {
    expect(vars).toEqual([RED.top, RED.mid, RED.bottom])
  } else {
    // Pre-feature no fire vars exist; the red hexes ride directly on the gradients (5-red, 8).
    expect(vars).toEqual(["", "", ""])
  }
})

test("red baseline: wordmark gradient stops resolve to the red palette (5-red)", async ({ page, request }) => {
  await ensureRed(request)
  await openNewSession(page)
  expect(await wordmarkStopColors(page)).toEqual([RED.top, RED.mid, RED.bottom].map(hexToRgb))
})

test("tetris egg: #tetris-fire defs follow the palette (6)", async ({ page }) => {
  // The egg only mounts during pointer gameplay (out of scope), so its defs are asserted on the
  // shipped chunk. The binary deployed today predates the egg entirely, so this needs the feature
  // swap; per-color runtime resolution of the fire vars is proven by the :root assertion.
  test.skip(!deployed, "the deployed binary predates the Tetris egg (HALO_FEATURE_DEPLOYED=1)")
  await openNewSession(page)
  const chunk = await tetrisChunk(page)
  expect(chunk).toContain("var(--halo-fire-top)")
  expect(chunk).toContain("var(--halo-fire-mid)")
  expect(chunk).toContain("var(--halo-fire-bottom)")
})

test("red regression: favicon bytes and fire hexes equal the pre-feature values (8)", async ({ request, page }) => {
  await ensureRed(request)
  const html = await rawHtml(request)
  const hrefs = iconHrefs(html)
  const urls = [
    absoluteUrl(hrefs.favicon!),
    absoluteUrl(hrefs.appleTouch!),
    ...(await manifestIconUrls(request, hrefs.manifest!)),
  ]

  for (const url of urls) {
    const name = servedName(url)
    expect(await assetSha256(request, url), `${name} stays byte-identical to the pre-feature red asset`).toBe(
      PRE_FEATURE_SHA256[name as keyof typeof PRE_FEATURE_SHA256],
    )
  }

  await openNewSession(page)
  expect(await wordmarkStopColors(page)).toEqual([hexToRgb("#ff5400"), hexToRgb("#d90429"), hexToRgb("#660708")])
})

// The seven non-red colors need a config write, which the pre-feature binary rejects; the matrix
// switches on with the deployed binary. Each test owns its PATCH→GET round trip (assertion 1) and
// then the pre-paint HTML, asset bytes, CSS vars and wordmark stops for its color (assertions 2-5).
for (const color of COLOR_IDS.filter((id) => id !== "red")) {
  test(`${color}: config round trip, pre-paint HTML, assets, vars and wordmark (1-5)`, async ({ request, page }) => {
    test.skip(!deployed, "color switching needs the feature binary (HALO_FEATURE_DEPLOYED=1)")

    await setConfigColor(request, color)
    await expectConfigColor(request, color)

    const html = await rawHtml(request)
    const hrefs = iconHrefs(html)
    expect(html).toContain(`data-halo-color="${color}"`)
    expect(hrefs.favicon).toContain(`/${color}/`)
    expect(hrefs.appleTouch).toContain(`/${color}/`)

    const channel = iconChannel(html)
    const manifestIcons = await manifestIconUrls(request, hrefs.manifest!)
    for (const url of [absoluteUrl(hrefs.favicon!), absoluteUrl(hrefs.appleTouch!), ...manifestIcons]) {
      const name = servedName(url)
      expect(await assetSha256(request, url), `${name} matches the ${color} repo asset`).toBe(
        sha256(readFileSync(repoAssetFile(channel, color, name))),
      )
    }
    for (const url of manifestIcons) expect(url).toContain(`/${color}/`)

    await openNewSession(page)
    await expect(page.locator("html")).toHaveAttribute("data-halo-color", color)
    expect(await fireVars(page)).toEqual([PALETTE[color].top, PALETTE[color].mid, PALETTE[color].bottom])
    expect(await wordmarkStopColors(page)).toEqual(
      [PALETTE[color].top, PALETTE[color].mid, PALETTE[color].bottom].map(hexToRgb),
    )
  })
}

test("settings: Server-tab row switches the color and survives a reload (7)", async ({ request, page }) => {
  test.skip(!deployed, "the Halo color row needs the feature binary (HALO_FEATURE_DEPLOYED=1)")

  const before = await configColor(request)
  const target = COLOR_IDS.find((id) => id !== before)!

  await page.goto(authedUrl("/settings"), { waitUntil: "load" })
  const settings = page.getByTestId("settings-screen")
  await expect(settings).toBeVisible()
  // The row lives on the Server tab next to the shell setting: like the shell, the halo color is
  // server-scoped, not a client-side appearance preference.
  await settings.getByRole("tab", { name: "Server", exact: true }).click()
  await expect(page).toHaveURL(/tab=servers/)

  // Contract (plan §3.4): a "Halo color" SettingsRow whose control is a radiogroup of 8 swatch
  // radios (button elements carrying role="radio"). The `has` locator must be rooted at the page:
  // a locator rooted at `settings` is resolved inside each candidate row, where the screen
  // element can never appear.
  const row = settings.locator('[data-component="settings-row"]').filter({
    has: page.locator('[data-slot="settings-row-title"]', { hasText: "Halo color" }),
  })
  await expect(row).toHaveCount(1)
  await expect(row.locator('[data-slot="settings-row-control"] [role="radio"]')).toHaveCount(8)

  // Readiness, not visibility: until the first config load lands the group shows the default (red),
  // and a click on the radio that looks checked is swallowed (no change -> no PATCH). The radio
  // matching the stored color being checked is the state the click below requires.
  await expect(row.getByRole("radio", { name: new RegExp(`^${before ?? "red"}$`, "i") })).toBeChecked()

  const patch = page.waitForResponse(
    (response) => response.request().method() === "PATCH" && response.url().includes("/api/experimental/config"),
  )
  await row.getByRole("radio", { name: new RegExp(`^${target}$`, "i") }).click()
  const response = await patch
  expect(response.status()).toBe(204)
  expect(response.request().postDataJSON()).toMatchObject({ halo: { color: target } })
  await expectConfigColor(request, target)

  // Survives a reload: the server re-injects the color into the fresh HTML and the config kept it.
  await page.goto(authedUrl("/settings?tab=servers"), { waitUntil: "load" })
  await expect(page.locator("html")).toHaveAttribute("data-halo-color", target)
  await expectConfigColor(request, target)
})

test("badge: gray letter badges wear the halo gradient and contrast ink (10)", async ({ page, request }) => {
  test.skip(!deployed, "the halo-painted badge needs the feature binary (HALO_FEATURE_DEPLOYED=1)")
  // Frozen like the palette: the ink each mid stop must judge to (haloInk's contract).
  const ink = {
    red: "#ffffff",
    blue: "#ffffff",
    green: "#ffffff",
    white: "#000000",
    yellow: "#000000",
    cyan: "#ffffff",
    magenta: "#ffffff",
    violet: "#ffffff",
  } as const

  const color = ((await configColor(request)) ?? "red") as keyof typeof ink
  await page.goto(authedUrl("/"), { waitUntil: "load" })
  // The sidebar session rows carry the gray letter badges on every live instance.
  const badges = page.locator('[data-slot="project-avatar-surface"][data-variant="gray"]', {
    has: page.locator('[data-slot="project-avatar-initial"]'),
  })
  await expect(badges.first()).toBeVisible()
  const paints = await badges.evaluateAll((els) =>
    els.map((el) => {
      const style = getComputedStyle(el)
      return [style.color, style.backgroundImage]
    }),
  )
  for (const [paintColor, paintBackground] of paints) {
    expect(paintColor, "letter ink is the contrast color for the mid stop").toBe(hexToRgb(ink[color]))
    expect(paintBackground, "surface paints the fire gradient (mid stop present)").toContain(hexToRgb(PALETTE[color].mid))
  }
})

// halo.name: an instance label appended to the window title and the PWA name so installed PWAs
// are distinguishable ("OpenCodeHalo - L9"). The block runs only when HALO_INSTANCE_NAME declares
// the name the instance is configured with, and needs the name-feature binary (PATCH + injection),
// so it rides the same deployed gate as the color matrix. It sits after the color tests (the
// color is then whatever the settings test left) and restores the entry name itself.
function nameGate() {
  test.skip(!deployed, "halo.name needs the feature binary (HALO_FEATURE_DEPLOYED=1)")
  test.skip(!instanceName, "the halo.name block needs HALO_INSTANCE_NAME (the configured instance name)")
}

test("halo.name: served HTML carries data-halo-name and the rewritten title (a)", async ({ request }) => {
  nameGate()
  const html = await rawHtml(request)
  const color = await configColor(request)
  // Contract: data-halo-name sits on <html> right after data-halo-color.
  expect(html).toContain(`data-halo-color="${color}" data-halo-name="${instanceName}"`)
  expect(servedTitle(html), "static <title> in the served HTML").toBe(`OpenCodeHalo - ${instanceName}`)
})

test("halo.name: manifest name and short_name carry the instance label (b)", async ({ request }) => {
  nameGate()
  const html = await rawHtml(request)
  const response = await request.get(absoluteUrl(iconHrefs(html).manifest!), { headers: authHeaders() })
  expect(response.status()).toBe(200)
  const manifest = await response.json()
  expect(manifest.name).toBe(`OpenCodeHalo - ${instanceName}`)
  expect(manifest.short_name).toBe(`OpenCodeHalo - ${instanceName}`)
  // The name rewrite must not touch the icon srcs: they stay scoped to the current color dir.
  const color = await configColor(request)
  for (const icon of manifest.icons as { src: string }[]) expect(icon.src).toContain(`/${color}/`)
})

test("halo.name: runtime document.title carries the instance label (c)", async ({ page }) => {
  nameGate()
  // Untitled view (the draft): the runtime title is "OpenCodeHalo - <name>" with no session part.
  await openNewSession(page)
  await expect.poll(() => page.title(), { timeout: 10_000 }).toContain(`OpenCodeHalo - ${instanceName}`)
})

test("halo.name: PATCH round trip keeps halo.color and restores the entry name (d)", async ({ request }) => {
  nameGate()
  // A color is always configured by the time this test runs (the matrix and settings ran first);
  // the fallback only types the unset case away, mirroring the capture test.
  const colorBefore = (await configColor(request)) ?? "red"

  await setConfigName(request, "QA1")
  await expect.poll(() => configName(request), { timeout: 5_000 }).toBe("QA1")
  expect(await rawHtml(request)).toContain('data-halo-name="QA1"')
  // Explicit product contract: writing halo.name must not drop halo.color.
  expect(await configColor(request), "PATCH halo.name must not drop halo.color").toBe(colorBefore)

  // Explicit off: the PATCH merge stores "" (only null removes a key) and sanitizeName maps ""
  // to no label, so the served HTML drops data-halo-name and the title is the plain product name.
  await setConfigName(request, "")
  await expect.poll(() => configName(request) ?? "", { timeout: 5_000 }).toBe("")
  const off = await rawHtml(request)
  expect(off).not.toContain("data-halo-name")
  expect(servedTitle(off), "plain title while the label is off").toBe("OpenCodeHalo")

  // Restore the entry state. An explicit entry name restores by writing it back. An unset entry
  // means "derived from the hostname": PATCH cannot remove a single halo key ("" is the off
  // value, not a delete), so the section is dropped with halo:null and rebuilt with the entry
  // color - leaving halo.name absent, i.e. derived again.
  if (originalName) {
    await setConfigName(request, originalName)
    await expect.poll(() => configName(request), { timeout: 5_000 }).toBe(originalName)
    expect(await rawHtml(request)).toContain(`data-halo-name="${originalName}"`)
  } else {
    const clear = await request.patch(`${base}/api/experimental/config`, {
      headers: { ...authHeaders(), "content-type": "application/json" },
      data: { halo: null },
    })
    expect(clear.status(), "PATCH halo=null").toBe(204)
    await setConfigColor(request, colorBefore)
    await expectConfigColor(request, colorBefore)
    await expect.poll(() => configName(request), { timeout: 5_000 }).toBeUndefined()
    const restored = await rawHtml(request)
    expect(restored).toContain(`data-halo-name="${instanceName}"`)
    expect(servedTitle(restored), "derived title after restoring the unset entry").toBe(
      `OpenCodeHalo - ${instanceName}`,
    )
  }
})

test("restore the config color found on entry (9)", async ({ request }) => {
  test.skip(!deployed, "nothing was switched without the feature binary")
  test.skip(originalColor === undefined, "no entry color was captured because no color test ran")
  await setConfigColor(request, originalColor!)
  // Same PATCH->GET reload race as every other color round trip: the async config reload
  // (~300ms PubSub) may not have landed when the immediate GET answers, so poll.
  await expectConfigColor(request, originalColor!)
})
