import type { ServerConnection } from "../registry"

/**
 * The endpoint a server's transport uses. The event stream's reconnect resolves one, and a plugin can report another at
 * any time; a resolution the plugin overtook while it ran must not replace the newer endpoint.
 */
export type EndpointSyncState =
  | { readonly type: "idle"; readonly http: ServerConnection.HttpBase; readonly attempt: number }
  | { readonly type: "resolving"; readonly http: ServerConnection.HttpBase; readonly attempt: number }
  | { readonly type: "disposed" }

export type EndpointSyncEvent =
  | { readonly type: "endpoint.reported"; readonly http: ServerConnection.HttpBase }
  | { readonly type: "resolve.started" }
  | { readonly type: "resolve.succeeded"; readonly attempt: number; readonly http: ServerConnection.HttpBase }
  | { readonly type: "resolve.failed"; readonly attempt: number }
  | { readonly type: "disposed" }

export type EndpointSyncEffect =
  | { readonly type: "transport.update"; readonly http: ServerConnection.HttpBase }
  | { readonly type: "stream.resync" }

export type EndpointSyncTransition = {
  readonly state: EndpointSyncState
  readonly effects: readonly EndpointSyncEffect[]
}

export function createEndpointSyncState(http: ServerConnection.HttpBase): EndpointSyncState {
  return { type: "idle", http: plainEndpoint(http), attempt: 0 }
}

export function transitionEndpointSync(state: EndpointSyncState, event: EndpointSyncEvent): EndpointSyncTransition {
  if (state.type === "disposed") return { state, effects: [] }

  if (event.type === "disposed") return { state: { type: "disposed" }, effects: [] }

  if (event.type === "resolve.started")
    return { state: { type: "resolving", http: state.http, attempt: state.attempt + 1 }, effects: [] }

  if (event.type === "endpoint.reported") {
    if (sameEndpoint(state.http, event.http)) return { state, effects: [] }
    const http = plainEndpoint(event.http)

    // A resolution still running is now stale: its result arrives in `idle` and is ignored.
    return {
      state: { type: "idle", http, attempt: state.attempt },
      effects: [{ type: "transport.update", http }, { type: "stream.resync" }],
    }
  }

  if (state.type !== "resolving" || event.attempt !== state.attempt) return { state, effects: [] }

  if (event.type === "resolve.failed" || sameEndpoint(state.http, event.http))
    return { state: { type: "idle", http: state.http, attempt: state.attempt }, effects: [] }
  const http = plainEndpoint(event.http)

  return { state: { type: "idle", http, attempt: state.attempt }, effects: [{ type: "transport.update", http }] }
}

/** Plain values, not a store proxy: a plugin's endpoint can already read the next credential when it is copied. */
function plainEndpoint(http: ServerConnection.HttpBase) {
  return { url: http.url, username: http.username, password: http.password }
}

function sameEndpoint(a: ServerConnection.HttpBase, b: ServerConnection.HttpBase) {
  return a.url === b.url && a.username === b.username && a.password === b.password
}
