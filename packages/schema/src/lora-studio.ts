export * as LoraStudio from "./lora-studio.js"

import { Schema } from "effect"
import { Rpc } from "./rpc.js"
import { optional } from "./schema.js"

/**
 * The contract of the lora-studio feature: LoRA image generation on the sd.cpp host, driven from the
 * side panel without a model in the path. The prompt is an input of `generate` only: no method
 * returns it, and no event carries it.
 */

/** One LoRA of a preset, with the weight the preset recommends. */
export interface Lora extends Schema.Schema.Type<typeof Lora> {}
export const Lora = Schema.Struct({
  file: Schema.String,
  weight: Schema.Number,
  trigger: Schema.NullOr(Schema.String),
}).annotate({ identifier: "LoraStudio.Lora" })

/** A base model plus the LoRAs trained for it, as the generator host's catalog lists them. */
export interface Preset extends Schema.Schema.Type<typeof Preset> {}
export const Preset = Schema.Struct({
  name: Schema.String,
  label: Schema.String,
  /** Display group of the dropdown, usually the base model family; missing = one flat list. */
  group: optional(Schema.String),
  baseModel: Schema.String,
  steps: Schema.Number,
  cfgScale: Schema.String,
  width: Schema.Number,
  height: Schema.Number,
  /** Pinned loader mode; the LoKr preset only applies under "immediately". */
  loraApplyMode: Schema.NullOr(Schema.String),
  /** LoRA tensors a verified run of this preset applies; a run that applies fewer is an error.
      Null when the host has not measured this preset: the panel then hides the hint. */
  verifiedTensors: Schema.NullOr(Schema.Number),
  /** How this base model takes a picture in: "ref" = the model sees a reference image,
      "img2img" = the denoising starts from it. Empty or missing = the model cannot see,
      and the panel keeps the file dialog disabled. Optional so older hosts still parse. */
  refModes: optional(Schema.Array(Schema.Literals(["ref", "img2img"]))),
  sizes: Schema.Array(Schema.Number),
  loras: Schema.Array(Lora),
}).annotate({ identifier: "LoraStudio.Preset" })

export interface Presets extends Schema.Schema.Type<typeof Presets> {}
export const Presets = Schema.Struct({
  ok: Schema.Boolean,
  presets: Schema.Array(Preset),
  error: optional(Schema.String),
}).annotate({ identifier: "LoraStudio.Presets" })

/** One picture the generator host holds for a job: its id names the stored file. */
export interface Reference extends Schema.Schema.Type<typeof Reference> {}
export const Reference = Schema.Struct({
  id: Schema.String,
  /** Denoising strength for an img2img host; a seeing ("ref") model ignores it. */
  strength: optional(Schema.Number),
}).annotate({ identifier: "LoraStudio.Reference" })

export interface Health extends Schema.Schema.Type<typeof Health> {}
export const Health = Schema.Struct({
  ok: Schema.Boolean,
  /** Whether the generator host answered at all; false for both a dead host and a bad token. */
  reachable: Schema.Boolean,
  baseURL: Schema.String,
  sdCli: optional(Schema.String),
  gpu: optional(Schema.String),
  busy: Schema.Boolean,
  queued: Schema.Number,
  error: optional(Schema.String),
}).annotate({ identifier: "LoraStudio.Health" })

/** Shared defaults, held by the generator host so every client reads the same ones. */
export interface ServerDefaults extends Schema.Schema.Type<typeof ServerDefaults> {}
export const ServerDefaults = Schema.Struct({
  preset: Schema.String,
  width: Schema.Number,
  height: Schema.Number,
  format: Schema.String,
  steps: Schema.Number,
  cfg: Schema.String,
  /** -1 means a fresh random seed per run. */
  seed: Schema.Number,
  sizes: Schema.Array(Schema.Number),
}).annotate({ identifier: "LoraStudio.ServerDefaults" })

export interface PartialServerDefaults extends Schema.Schema.Type<typeof PartialServerDefaults> {}
export const PartialServerDefaults = Schema.Struct({
  preset: optional(Schema.String),
  width: optional(Schema.Number),
  height: optional(Schema.Number),
  format: optional(Schema.String),
  steps: optional(Schema.Number),
  cfg: optional(Schema.String),
  seed: optional(Schema.Number),
  sizes: optional(Schema.Array(Schema.Number)),
}).annotate({ identifier: "LoraStudio.PartialServerDefaults" })

export interface UiSettings extends Schema.Schema.Type<typeof UiSettings> {}
export const UiSettings = Schema.Struct({
  /** Start the prompt line masked; a display choice only, the value is never transformed. */
  maskByDefault: Schema.Boolean,
  /** Drop prompt text when the panel closes, so it stays in neither memory nor a file. */
  clearOnClose: Schema.Boolean,
  showInChatByDefault: Schema.Boolean,
  /** Include the prompt text in the chat notice; off shows the picture and its file name only. */
  keepInChat: Schema.Boolean,
}).annotate({ identifier: "LoraStudio.UiSettings" })

export interface PartialUiSettings extends Schema.Schema.Type<typeof PartialUiSettings> {}
export const PartialUiSettings = Schema.Struct({
  maskByDefault: optional(Schema.Boolean),
  clearOnClose: optional(Schema.Boolean),
  showInChatByDefault: optional(Schema.Boolean),
  keepInChat: optional(Schema.Boolean),
}).annotate({ identifier: "LoraStudio.PartialUiSettings" })

/** This machine's own bootstrap: how it reaches the generator host. Never leaves the machine. */
export interface LocalSettings extends Schema.Schema.Type<typeof LocalSettings> {}
export const LocalSettings = Schema.Struct({
  transport: Schema.String,
  baseURL: Schema.String,
  fallbackURL: Schema.NullOr(Schema.String),
  sshHost: Schema.NullOr(Schema.String),
  tokenEnv: Schema.String,
  /** Whether the token is in this process's environment; the value itself is never read out. */
  tokenSet: Schema.Boolean,
  outputDir: Schema.String,
  keepOnServer: Schema.Boolean,
}).annotate({ identifier: "LoraStudio.LocalSettings" })

export interface PartialLocalSettings extends Schema.Schema.Type<typeof PartialLocalSettings> {}
export const PartialLocalSettings = Schema.Struct({
  transport: optional(Schema.String),
  baseURL: optional(Schema.String),
  fallbackURL: optional(Schema.NullOr(Schema.String)),
  sshHost: optional(Schema.NullOr(Schema.String)),
  tokenEnv: optional(Schema.String),
  outputDir: optional(Schema.String),
  keepOnServer: optional(Schema.Boolean),
}).annotate({ identifier: "LoraStudio.PartialLocalSettings" })

export interface Settings extends Schema.Schema.Type<typeof Settings> {}
export const Settings = Schema.Struct({
  server: ServerDefaults,
  ui: UiSettings,
  local: LocalSettings,
  /** The client bootstrap file this view was read from. */
  configPath: Schema.String,
  /** Why that file was refused, when it was; an invalid file is never silently overwritten. */
  configError: optional(Schema.String),
}).annotate({ identifier: "LoraStudio.Settings" })

export interface SettingsPatch extends Schema.Schema.Type<typeof SettingsPatch> {}
export const SettingsPatch = Schema.Struct({
  server: optional(PartialServerDefaults),
  ui: optional(PartialUiSettings),
  local: optional(PartialLocalSettings),
}).annotate({ identifier: "LoraStudio.SettingsPatch" })

export const JobState = Schema.Literals(["queued", "running", "done", "error", "cancelled"])
export type JobState = typeof JobState.Type

export interface LoraApplied extends Schema.Schema.Type<typeof LoraApplied> {}
export const LoraApplied = Schema.Struct({
  applied: Schema.Number,
  expected: Schema.Number,
  notes: Schema.Array(Schema.String),
}).annotate({ identifier: "LoraStudio.LoraApplied" })

/** One generation, as the panel shows it and as the chat notice describes it. */
export interface Job extends Schema.Schema.Type<typeof Job> {}
export const Job = Schema.Struct({
  id: Schema.String,
  state: JobState,
  sessionID: Schema.String,
  preset: Schema.String,
  width: Schema.Number,
  height: Schema.Number,
  format: Schema.String,
  createdAt: Schema.Number,
  startedAt: Schema.NullOr(Schema.Number),
  finishedAt: Schema.NullOr(Schema.Number),
  elapsedS: Schema.NullOr(Schema.Number),
  step: Schema.NullOr(Schema.Number),
  total: Schema.NullOr(Schema.Number),
  itPerS: Schema.NullOr(Schema.Number),
  etaS: Schema.NullOr(Schema.Number),
  /** Absolute path of the saved picture once it is on this machine. */
  path: optional(Schema.String),
  bytes: optional(Schema.Number),
  loraApplied: optional(LoraApplied),
  error: optional(Schema.String),
  showInChat: Schema.Boolean,
}).annotate({ identifier: "LoraStudio.Job" })

export interface GenerateInput extends Schema.Schema.Type<typeof GenerateInput> {}
export const GenerateInput = Schema.Struct({
  sessionID: Schema.String,
  preset: Schema.String,
  /** The only place the prompt exists on this side: it goes to the generator host and nowhere else. */
  prompt: Schema.String.check(Schema.isMinLength(1)),
  loras: optional(Schema.Array(Lora)),
  width: optional(Schema.Number),
  height: optional(Schema.Number),
  steps: optional(Schema.Number),
  cfg: optional(Schema.String),
  seed: optional(Schema.Number),
  format: optional(Schema.String),
  negative: optional(Schema.String),
  /** A picture the model should work from, uploaded through `uploadReference` first. */
  reference: optional(Reference),
  showInChat: Schema.Boolean,
  /** Where the picture is saved; the panel passes the session's directory, the tool resolves its own.
   * The configured output folder then nests under it, or replaces it when absolute. */
  directory: optional(Schema.String),
}).annotate({ identifier: "LoraStudio.GenerateInput" })

const empty = Schema.toStandardSchemaV1(Schema.Struct({}))

export const Definition = Rpc.define({
  id: "lora-studio",
  methods: {
    health: { input: empty, output: Schema.toStandardSchemaV1(Health) },
    presets: { input: empty, output: Schema.toStandardSchemaV1(Presets) },
    settings: { input: empty, output: Schema.toStandardSchemaV1(Settings) },
    saveSettings: {
      input: Schema.toStandardSchemaV1(SettingsPatch),
      output: Schema.toStandardSchemaV1(Settings),
    },
    generate: { input: Schema.toStandardSchemaV1(GenerateInput), output: Schema.toStandardSchemaV1(Job) },
    /** Hands one picture to the host so a later `generate` may reference it; returns the host's id. */
    uploadReference: {
      input: Schema.toStandardSchemaV1(
        Schema.Struct({
          /** Base64 of the encoded picture, no data-URL prefix. */
          data: Schema.String,
          ext: Schema.Literals(["png", "jpg", "webp"]),
        }),
      ),
      output: Schema.toStandardSchemaV1(Schema.Struct({ id: Schema.String })),
    },
    status: {
      input: Schema.toStandardSchemaV1(Schema.Struct({ id: Schema.String })),
      output: Schema.toStandardSchemaV1(Schema.NullOr(Job)),
    },
    jobs: {
      input: Schema.toStandardSchemaV1(Schema.Struct({ sessionID: Schema.String })),
      output: Schema.toStandardSchemaV1(Schema.Struct({ jobs: Schema.Array(Job) })),
    },
    cancel: {
      input: Schema.toStandardSchemaV1(Schema.Struct({ id: Schema.String })),
      output: Schema.toStandardSchemaV1(Schema.Struct({ cancelled: Schema.Boolean })),
    },
  },
  events: {
    progress: { schema: Schema.toStandardSchemaV1(Schema.Struct({ job: Job })) },
  },
})
