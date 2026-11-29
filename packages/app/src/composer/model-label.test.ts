import { expect, test } from "bun:test"
import { composerModelLabelKey, composerModelLabels, composerProviderName } from "./model-label"

function provider(
  id: string,
  name: string,
  options: { canonical?: string; integrationID?: string; models?: readonly (readonly [string, string])[] } = {},
) {
  return {
    id,
    name,
    canonical: options.canonical,
    integrationID: options.integrationID,
    models: Object.fromEntries((options.models ?? [["m", "Model"]]).map(([id, name]) => [id, { id, name }])),
  }
}

function catalog(...providers: ReturnType<typeof provider>[]) {
  return new Map(providers.map((provider) => [provider.id, provider]))
}

function label(labels: ReturnType<typeof composerModelLabels>, providerID: string, modelID: string) {
  return labels.get(composerModelLabelKey(providerID, modelID))
}

test("names providers from the catalog and falls back to the raw ID", () => {
  const all = catalog(provider("halogen", "Halogen"))

  expect(composerProviderName("halogen", all)).toBe("Halogen")
  expect(composerProviderName("unknown", all)).toBe("unknown")
})

test("only connected providers get labels", () => {
  const labels = composerModelLabels(catalog(provider("halogen", "Halogen"), provider("llama-cpp", "llama.cpp")), [
    "halogen",
  ])

  expect(label(labels, "halogen", "m")).toEqual({ provider: "Halogen", model: "Model" })
  expect(label(labels, "llama-cpp", "m")).toBeUndefined()
})

test("duplicate provider labels use raw IDs only for overlapping model labels", () => {
  const labels = composerModelLabels(
    catalog(
      provider("a", "OpenAI", {
        models: [
          ["m", "Model"],
          ["other", "Other"],
        ],
      }),
      provider("b", "OpenAI"),
    ),
  )

  expect(label(labels, "a", "m")).toEqual({ provider: "a", model: "Model" })
  expect(label(labels, "b", "m")).toEqual({ provider: "b", model: "Model" })
  expect(label(labels, "a", "other")).toEqual({ provider: "OpenAI", model: "Other" })
})

test.each([
  { ids: ["gemini-4-argon", "gemini-4-argon-eap"], expected: ["Gemini", "Gemini (eap)"] },
  { ids: ["v1", "v2"], expected: ["Gemini (v1)", "Gemini (v2)"] },
  {
    ids: ["accounts/fireworks/models/glm", "accounts/fireworks/routers/glm-spot"],
    expected: ["Gemini (models/glm)", "Gemini (routers/glm-spot)"],
  },
])("same-route duplicate model names show only where their IDs differ: $ids", (row) => {
  const labels = composerModelLabels(
    catalog(provider("google", "Google", { models: row.ids.map((id) => [id, "Gemini"] as const) })),
  )

  expect(row.ids.map((id) => label(labels, "google", id)?.model)).toEqual([...row.expected])
})

test("a peer group with provider and model duplicates needs both qualifiers", () => {
  const labels = composerModelLabels(
    catalog(
      provider("a", "OpenAI", {
        models: [
          ["v1", "GPT"],
          ["v2", "GPT"],
        ],
      }),
      provider("b", "OpenAI", { models: [["m", "GPT"]] }),
    ),
  )

  expect(label(labels, "a", "v1")).toEqual({ provider: "a", model: "GPT (v1)" })
  expect(label(labels, "a", "v2")).toEqual({ provider: "a", model: "GPT (v2)" })
  expect(label(labels, "b", "m")).toEqual({ provider: "b", model: "GPT" })
})

test("drops the (latest) marker and keeps provider names verbatim", () => {
  const all = catalog(provider("custom", "  Custom / Proxy  ", { models: [["m", "GPT (latest)"]] }))

  expect(label(composerModelLabels(all), "custom", "m")).toEqual({ provider: "  Custom / Proxy  ", model: "GPT" })
})

test("tuple keys keep slash-containing provider and model identities separate", () => {
  const labels = composerModelLabels(
    catalog(
      provider("company", "Company", { models: [["openai/gpt", "First model"]] }),
      provider("company/openai", "Other", { models: [["gpt", "Second model"]] }),
    ),
  )

  expect(composerModelLabelKey("company", "openai/gpt")).toBe('["company","openai/gpt"]')
  expect(labels.size).toBe(2)
  expect(label(labels, "company", "openai/gpt")).toEqual({ provider: "Company", model: "First model" })
  expect(label(labels, "company/openai", "gpt")).toEqual({ provider: "Other", model: "Second model" })
})

test("a model's faster and slower speeds show under the model's own name", () => {
  const labels = composerModelLabels(
    new Map([
      [
        "openai",
        {
          id: "openai",
          name: "OpenAI",
          models: {
            "gpt-5.5": { id: "gpt-5.5", name: "GPT-5.5" },
            "gpt-5.5-fast": { id: "gpt-5.5-fast", name: "GPT-5.5 Fast", speed: { base: "gpt-5.5" } },
            // Its model is not offered, so it is listed under its own name.
            "gpt-6-flex": { id: "gpt-6-flex", name: "GPT-6 Flex", speed: { base: "gpt-6" } },
          },
        },
      ],
    ]),
  )

  const label = (id: string) => labels.get(composerModelLabelKey("openai", id))?.model

  expect(label("gpt-5.5")).toBe("GPT-5.5")
  expect(label("gpt-5.5-fast")).toBe("GPT-5.5")
  expect(label("gpt-6-flex")).toBe("GPT-6 Flex")
})
