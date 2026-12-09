import path from "node:path"
import { expect } from "bun:test"
import { Context, DateTime, Effect, Schema } from "effect"
import { Database } from "@opencode/core/database/database"
import { Global } from "@opencode/util/global"
import { SessionMessage } from "@opencode/core/session/message"
import { Session } from "@opencode/schema/session"
import { SessionMessageTable } from "@opencode/core/session/sql"
import { SessionSearchIndex } from "@opencode/core/session/search-index"
import { tempGlobalLayer } from "../../core/test/fixture/global"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { serveRoutes } from "./fixture/routes"

const encode = Schema.encodeSync(SessionMessage.Info)
const NOW = Date.parse("2026-11-20T12:00:00Z")

it.live("searches chat content over HTTP, newest hit with snippet first, and reports 503 while the index is missing", () =>
  Effect.gen(function* () {
    const dir = yield* tmpdirScoped("opencode-content-search-")
    const server = yield* serveRoutes(
      { app: { version: "test" }, database: { path: path.join(dir.path, "opencode.db") }, fs: { filewatcher: false } },
      [Global.node.replace(tempGlobalLayer)],
    )
    const db = Context.get(server.context, Database.Service).db
    const get = (route: string) =>
      Effect.promise(async () => {
        const response = await server.fetch(`http://opencode.local${route}`)
        return { status: response.status, body: await response.json().catch(() => undefined) }
      })

    // Without the index the endpoint says so instead of pretending nothing matched.
    const unavailable = yield* get("/api/session/search?query=walrus")
    expect(unavailable.status).toBe(503)

    const sessionID = yield* Effect.promise(async () => {
      const response = await server.fetch("http://opencode.local/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "HWiNFO DOS notes" }),
      })
      expect(response.status).toBe(200)
      return ((await response.json()) as { data: { id: string } }).data.id
    })
    const addUser = (id: string, text: string, created: number, seq: number) => {
      const message = SessionMessage.User.make({
        id: SessionMessage.ID.make(id),
        type: "user",
        text,
        time: { created: DateTime.makeUnsafe(created) },
      })
      const { id: _, type, ...data } = encode(message)
      return db
        .insert(SessionMessageTable)
        .values({
          id: SessionMessage.ID.make(id),
          session_id: Session.ID.make(sessionID),
          type,
          seq,
          time_created: created,
          time_updated: created,
          data,
        })
        .run()
        .pipe(Effect.orDie)
    }
    yield* addUser("msg_old", "first walrus mention", NOW - 10_000, 1)
    yield* addUser("msg_new", "alpha\nthe newest walrus line\nomega", NOW, 2)
    yield* SessionSearchIndex.ensure(db)
    while (!(yield* SessionSearchIndex.buildChunk(db)).done) {}

    const found = yield* get("/api/session/search?query=walrus")
    expect(found.status).toBe(200)
    const data = (found.body as { data: Record<string, unknown>[] }).data
    expect(data.length).toBe(1)
    expect(data[0]).toMatchObject({
      sessionID,
      title: "HWiNFO DOS notes",
      messageID: "msg_new",
      snippet: "alpha\nthe newest walrus line\nomega",
    })

    // A blank query answers with an empty list, not an error.
    const blank = yield* get("/api/session/search?query=%20")
    expect(blank.status).toBe(200)
    expect((blank.body as { data: unknown[] }).data).toEqual([])
  }).pipe(Effect.scoped),
)
