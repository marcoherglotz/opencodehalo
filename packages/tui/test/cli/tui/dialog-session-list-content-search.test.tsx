/** @jsxImportSource @opentui/solid */
import { expect, test } from "bun:test"
import { testRender } from "@opentui/solid"
import { onMount } from "solid-js"
import { DialogSessionList } from "../../../src/component/dialog-session-list"
import { ConfigProvider } from "../../../src/config"
import { ArgsProvider } from "../../../src/context/args"
import { ClientProvider } from "../../../src/context/client"
import { DataProvider } from "../../../src/context/data"
import { Keymap } from "../../../src/context/keymap"
import { LocalProvider } from "../../../src/context/local"
import { LocationProvider } from "../../../src/context/location"
import { PermissionProvider } from "../../../src/context/permission"
import { RouteProvider } from "../../../src/context/route"
import { TuiAppProvider } from "../../../src/context/runtime"
import { SessionTabsProvider } from "../../../src/context/session-tabs"
import { StorageProvider, useStorage } from "../../../src/context/storage"
import { ThemeProvider } from "../../../src/context/theme"
import { DialogProvider, useDialog } from "../../../src/ui/dialog"
import { ToastProvider } from "../../../src/ui/toast"
import { createApi, createEventStream, createFetch, directory, json, type FetchHandler } from "../../fixture/tui-client"
import { emptyThemeSource, tmpdir } from "../../fixture/fixture"
import { TestTuiContexts } from "../../fixture/tui-environment"
import { createTuiResolvedConfig } from "../../fixture/tui-runtime"

function session(id: string, title: string, updated: number) {
  return {
    id,
    projectID: "proj_test",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: updated, updated },
    title,
    location: { directory },
  }
}

// The server formats content-match times as "YYYY-MM-DD HH:MM" in UTC.
function isoUpdated(ms: number) {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ")
}

function contentMatch(sessionID: string, title: string, updated: string, snippet: string) {
  return { sessionID, title, directory, updated, messageID: `msg_${sessionID}`, time: updated, snippet }
}

async function renderSessionList(
  sessions: ReturnType<typeof session>[],
  handler?: FetchHandler,
  options: { searchChatContent?: boolean } = {},
) {
  const events = createEventStream()
  const calls = createFetch(async (url, request) => {
    const handled = await handler?.(url, request)
    if (handled) return handled
    if (url.pathname === "/api/session/active") return json({ data: {} })
    const routed = sessions.find((session) => url.pathname === `/api/session/${session.id}`)
    if (routed && request.method === "GET") return json({ data: routed })
    if (url.pathname !== "/api/session") return undefined
    const parentID = url.searchParams.get("parentID")
    if (parentID && parentID !== "null") return json({ data: [], cursor: {} })
    return json({ data: sessions, cursor: {} })
  }, events)
  const temporary = await tmpdir()
  let storage!: ReturnType<typeof useStorage>

  function Probe() {
    const dialog = useDialog()
    storage = useStorage()
    onMount(() => dialog.replace(() => <DialogSessionList />))
    return null
  }

  const app = await testRender(
    () => (
      <TestTuiContexts paths={{ state: temporary.path, home: temporary.path }}>
        <TuiAppProvider value={{ name: "test", version: "test", channel: "test" }}>
          <StorageProvider>
            <ArgsProvider>
              <ConfigProvider
                config={createTuiResolvedConfig({
                  tabs: { mode: "off" },
                  animations: false,
                  experimental: { "new-designs": false },
                  session: { search_chat_content: options.searchChatContent ?? true },
                })}
              >
                <Keymap.Provider>
                  <ToastProvider>
                    <RouteProvider initialRoute={{ type: "home" }}>
                      <ClientProvider api={createApi(calls.fetch)}>
                        <PermissionProvider>
                          <DataProvider directory={directory}>
                            <LocationProvider>
                              <SessionTabsProvider>
                                <ThemeProvider mode="dark" source={emptyThemeSource}>
                                  <LocalProvider>
                                    <DialogProvider>
                                      <Probe />
                                    </DialogProvider>
                                  </LocalProvider>
                                </ThemeProvider>
                              </SessionTabsProvider>
                            </LocationProvider>
                          </DataProvider>
                        </PermissionProvider>
                      </ClientProvider>
                    </RouteProvider>
                  </ToastProvider>
                </Keymap.Provider>
              </ConfigProvider>
            </ArgsProvider>
          </StorageProvider>
        </TuiAppProvider>
      </TestTuiContexts>
    ),
    { width: 100, height: 30, kittyKeyboard: true },
  )
  app.renderer.start()

  return {
    app,
    async [Symbol.asyncDispose]() {
      app.renderer.destroy()
      await storage.flush()
      await temporary[Symbol.asyncDispose]()
    },
  }
}

test("merges chat-content matches into the session list", async () => {
  const now = Date.now()
  const contentQueries: (string | null)[] = []
  await using setup = await renderSessionList(
    [session("ses_alpha", "Alpha plan", now - 120_000)],
    async (url) => {
      if (url.pathname !== "/api/session/search") return undefined
      contentQueries.push(url.searchParams.get("query"))
      return json({
        data: [
          contentMatch("ses_alpha", "Alpha plan", isoUpdated(now - 60_000), "alpha snippet one\nalpha snippet two"),
          contentMatch("ses_beta", "Beta from content", isoUpdated(now), "beta snippet one\nbeta snippet two"),
        ],
      })
    },
  )
  await setup.app.waitForFrame((frame) => frame.includes("Alpha plan"))

  setup.app.mockInput.typeText("plan")
  const frame = await setup.app.waitForFrame((frame) => frame.includes("Beta from content"))

  expect(contentQueries).toContain("plan")
  // The title match keeps a single row and gains the snippet under it.
  expect(frame.split("Alpha plan").length - 1).toBe(1)
  expect(frame).toContain("alpha snippet one")
  expect(frame).toContain("alpha snippet two")
  // The content-only session is merged by update time, newest first.
  expect(frame.indexOf("Beta from content")).toBeLessThan(frame.indexOf("Alpha plan"))
  expect(frame).toContain("beta snippet one")
})

test("skips the chat-content search when the setting is off", async () => {
  const now = Date.now()
  const contentQueries: (string | null)[] = []
  const listQueries: (string | null)[] = []
  await using setup = await renderSessionList(
    [session("ses_alpha", "Alpha plan", now)],
    async (url) => {
      if (url.pathname === "/api/session") listQueries.push(url.searchParams.get("search"))
      if (url.pathname !== "/api/session/search") return undefined
      contentQueries.push(url.searchParams.get("query"))
      return json({ data: [contentMatch("ses_beta", "Beta from content", isoUpdated(now), "beta snippet")] })
    },
    { searchChatContent: false },
  )
  await setup.app.waitForFrame((frame) => frame.includes("Alpha plan"))

  setup.app.mockInput.typeText("plan")
  await setup.app.waitFor(() => listQueries.includes("plan"))
  const frame = await setup.app.waitForFrame((frame) => frame.includes("Alpha plan"))

  expect(contentQueries).toEqual([])
  expect(frame).not.toContain("Beta from content")
})

test("degrades to title-only results when the content index is unavailable", async () => {
  const now = Date.now()
  const contentQueries: (string | null)[] = []
  const listQueries: (string | null)[] = []
  await using setup = await renderSessionList(
    [session("ses_alpha", "Alpha plan", now)],
    async (url) => {
      if (url.pathname === "/api/session") listQueries.push(url.searchParams.get("search"))
      if (url.pathname !== "/api/session/search") return undefined
      contentQueries.push(url.searchParams.get("query"))
      return json({ message: "search index unavailable" }, { status: 503 })
    },
  )
  await setup.app.waitForFrame((frame) => frame.includes("Alpha plan"))

  setup.app.mockInput.typeText("plan")
  await setup.app.waitFor(() => listQueries.includes("plan"))
  const frame = await setup.app.waitForFrame((frame) => frame.includes("Alpha plan"))

  // The endpoint was tried, but its 503 only removes the content matches.
  expect(contentQueries).toContain("plan")
  expect(frame).not.toContain("Beta from content")
  expect(frame).toContain("Alpha plan")
})