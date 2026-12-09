export * as SdLoraClient from "./client.js"

import type { SdLora } from "@opencode/schema/sd-lora"

/**
 * The generator host's HTTP API. Plain fetch: every call is one request with a short timeout, and
 * the plugin owns the retry and queue policy, not the transport.
 *
 * The prompt is only ever sent, never returned: no response type carries it.
 */

export interface Target {
  readonly baseURL: string
  readonly token: string
}

export class Unreachable extends Error {
  readonly _tag = "SdLoraUnreachable"
  constructor(
    readonly baseURL: string,
    readonly detail: string,
  ) {
    super(`sd-lora host ${baseURL} unreachable: ${detail}`)
  }
}

export class Refused extends Error {
  readonly _tag = "SdLoraRefused"
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(detail)
  }
}

const TIMEOUT = { health: 5_000, read: 10_000, write: 15_000, bytes: 60_000 } as const

function request(target: Target, method: string, route: string, ms: number, body?: unknown) {
  const init: RequestInit = {
    method,
    headers: { authorization: `Bearer ${target.token}`, ...(body ? { "content-type": "application/json" } : {}) },
    signal: AbortSignal.timeout(ms),
    ...(body ? { body: JSON.stringify(body) } : {}),
  }

  return fetch(target.baseURL + route, init).catch((error: unknown) => {
    throw new Unreachable(target.baseURL, error instanceof Error ? error.message : String(error))
  })
}

async function json<T>(target: Target, method: string, route: string, ms: number, body?: unknown): Promise<T> {
  const response = await request(target, method, route, ms, body)
  const text = await response.text()
  if (!response.ok)
    throw new Refused(
      response.status,
      text ? `${response.status} ${route}: ${text.slice(0, 300)}` : `${response.status} ${route}`,
    )
  return (text ? JSON.parse(text) : {}) as T
}

export function health(target: Target) {
  return json<SdLora.Health>(target, "GET", "/health", TIMEOUT.health)
}

export function presets(target: Target) {
  return json<{ presets: SdLora.Preset[] }>(target, "GET", "/presets", TIMEOUT.read)
}

/** Shared defaults, held on the host. A host that does not serve them answers 404. */
export async function settings(target: Target): Promise<{ server?: SdLora.ServerDefaults; ui?: SdLora.UiSettings }> {
  try {
    return await json<{ server?: SdLora.ServerDefaults; ui?: SdLora.UiSettings }>(
      target,
      "GET",
      "/settings",
      TIMEOUT.read,
    )
  } catch (error) {
    if (error instanceof Refused && error.status === 404) return {}
    throw error
  }
}

/** Writes the shared defaults back. A host without the endpoint keeps the client's local overrides. */
export async function putSettings(
  target: Target,
  patch: { server?: Partial<SdLora.ServerDefaults>; ui?: Partial<SdLora.UiSettings> },
): Promise<boolean> {
  try {
    await json(target, "PUT", "/settings", TIMEOUT.write, patch)
    return true
  } catch (error) {
    if (error instanceof Refused && (error.status === 404 || error.status === 405)) return false
    throw error
  }
}

export interface RemoteJob {
  id: string
  state: SdLora.JobState
  preset: string
  width: number
  height: number
  format: string
  step?: number | null
  total?: number | null
  itPerS?: number | null
  etaS?: number | null
  elapsedS?: number | null
  bytes?: number
  loraApplied?: SdLora.LoraApplied
  error?: string
}

export interface GenerateRequest {
  preset: string
  prompt: string
  loras?: readonly SdLora.Lora[]
  width?: number
  height?: number
  steps?: number
  cfg?: string
  seed?: number
  format?: string
  negative?: string
}

export function generate(target: Target, input: GenerateRequest) {
  return json<{ jobId: string }>(target, "POST", "/generate", TIMEOUT.write, input)
}

export function status(target: Target, id: string) {
  return json<RemoteJob>(target, "GET", `/job/${id}`, TIMEOUT.read)
}

export function cancel(target: Target, id: string) {
  return json<{ cancelled: boolean }>(target, "DELETE", `/job/${id}`, TIMEOUT.read)
}

/** The finished picture, as bytes. The host deletes its copy once it has been fetched. */
export async function image(target: Target, id: string): Promise<Uint8Array> {
  const response = await request(target, "GET", `/job/${id}/image`, TIMEOUT.bytes)
  if (!response.ok) throw new Refused(response.status, `${response.status} while fetching the image of ${id}`)

  return new Uint8Array(await response.arrayBuffer())
}
