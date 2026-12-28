export * as LoraStudioConfig from "./config.js"

import { Schema } from "effect"
import { optional } from "@opencode/schema/schema"
import { LoraStudio } from "@opencode/schema/lora-studio"
import { readFileSync } from "node:fs"
import fs from "node:fs/promises"
import path from "node:path"

/**
 * This machine's bootstrap file, `<config>/lora-studio.json`: how this client reaches the generator
 * host, plus this machine's own overrides. The catalog and the shared defaults live on the
 * generator host; the token lives only in the environment.
 */

export const DEFAULT_SERVER: LoraStudio.ServerDefaults = {
  preset: "krea2-turbo",
  width: 1024,
  height: 1024,
  format: "png",
  steps: 8,
  cfg: "1.0",
  seed: -1,
  sizes: [512, 768, 1024, 1344],
}

export const DEFAULT_UI: LoraStudio.UiSettings = {
  maskByDefault: true,
  clearOnClose: true,
  showInChatByDefault: false,
  keepInChat: false,
}

const Host = Schema.Struct({
  transport: optional(Schema.String),
  baseURL: Schema.String,
  fallbackURL: optional(Schema.String),
  sshHost: optional(Schema.NullOr(Schema.String)),
  tokenEnv: optional(Schema.String),
})

const Output = Schema.Struct({
  dir: optional(Schema.String),
  keepOnServer: optional(Schema.Boolean),
})

const Overrides = Schema.Struct({
  server: optional(LoraStudio.PartialServerDefaults),
  ui: optional(LoraStudio.PartialUiSettings),
})

const File = Schema.Struct({
  version: optional(Schema.Number),
  host: Host,
  output: optional(Output),
  overrides: optional(Overrides),
})
type File = Schema.Schema.Type<typeof File>

const decode = Schema.decodeUnknownOption(File)

export interface Local extends LoraStudio.LocalSettings {}

/** The parsed file plus why it was refused, so a broken file is reported instead of overwritten. */
export interface View {
  readonly local: Local
  readonly overrides: {
    readonly server?: Partial<LoraStudio.ServerDefaults>
    readonly ui?: Partial<LoraStudio.UiSettings>
  }
  readonly error?: string
}

export function read(file: string): View {
  const fallback: View = {
    local: {
      transport: "http",
      baseURL: "http://127.0.0.1:8790",
      fallbackURL: null,
      sshHost: null,
      tokenEnv: "LORA_STUDIO_TOKEN",
      tokenSet: false,
      outputDir: "generated-images",
      keepOnServer: false,
    },
    overrides: {},
    error: `not readable: ${file}`,
  }
  let text: string
  try {
    // Read synchronously: every caller is inside an Effect, and a missing file is the common case.
    text = readFileSync(file, "utf8")
  } catch {
    return fallback
  }
  const parsed = decodeJson(text)
  if (!parsed.ok) return { ...fallback, error: `${file}: ${parsed.error}` }
  const decoded = decode(parsed.value)
  if (decoded._tag !== "Some") return { ...fallback, error: `${file}: does not match the lora-studio.json schema` }
  const value = decoded.value
  const tokenEnv = value.host.tokenEnv ?? "LORA_STUDIO_TOKEN"

  return {
    local: {
      transport: value.host.transport ?? "http",
      baseURL: value.host.baseURL,
      fallbackURL: value.host.fallbackURL ?? null,
      sshHost: value.host.sshHost ?? null,
      tokenEnv,
      tokenSet: !!process.env[tokenEnv],
      outputDir: value.output?.dir ?? "generated-images",
      keepOnServer: value.output?.keepOnServer ?? false,
    },
    overrides: value.overrides ?? {},
  }
}

function decodeJson(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

/**
 * Merges a patch into the file and writes it atomically. Shared values (`server`, `ui`) belong to
 * the generator host and only land here as explicit overrides.
 */
export async function write(
  file: string,
  patch: LoraStudio.SettingsPatch,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const current = read(file)
  const raw: Record<string, unknown> = {
    version: 1,
    host: {
      transport: current.local.transport,
      baseURL: current.local.baseURL,
      ...(current.local.fallbackURL ? { fallbackURL: current.local.fallbackURL } : {}),
      sshHost: current.local.sshHost,
      tokenEnv: current.local.tokenEnv,
    },
    output: { dir: current.local.outputDir, keepOnServer: current.local.keepOnServer },
    overrides: current.overrides,
  }
  if (patch.local) {
    const host = raw.host as Record<string, unknown>
    const next = patch.local

    if (next.transport !== undefined) host.transport = next.transport
    if (next.baseURL !== undefined) host.baseURL = next.baseURL
    if (next.fallbackURL !== undefined) host.fallbackURL = next.fallbackURL
    if (next.sshHost !== undefined) host.sshHost = next.sshHost
    if (next.tokenEnv !== undefined) host.tokenEnv = next.tokenEnv
    raw.output = {
      dir: next.outputDir ?? current.local.outputDir,
      keepOnServer: next.keepOnServer ?? current.local.keepOnServer,
    }
  }
  if (patch.server || patch.ui) {
    const overrides = (raw.overrides ?? {}) as Record<string, unknown>
    if (patch.server) overrides.server = { ...(overrides.server as object), ...patch.server }
    if (patch.ui) overrides.ui = { ...(overrides.ui as object), ...patch.ui }
    raw.overrides = overrides
  }

  const text = JSON.stringify(raw, null, 2) + "\n"
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.tmp`)
  try {
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(tmp, text, { mode: 0o600 })
    await fs.rename(tmp, file)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}
