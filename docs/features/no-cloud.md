# No cloud, no catalog

The fork ships **no cloud providers and no third-party model catalog**. What remains is
exactly what your machine can reach.

## What was removed

- the models.dev cloud catalog and its bundled snapshot,
- cloud provider plugins (everything that is not a local/self-hosted endpoint),
- the Console/Go features and the `recommended_api` default that steered installs toward
  hosted models.

## What replaces them

You add providers yourself, the way the upstream docs describe custom providers — an
OpenAI-compatible endpoint is a `providers` entry with the
`@opencode/ai/providers/openai-compatible` package:

```jsonc
// ~/.config/opencodehalo/opencode.json
{
  "providers": {
    "local": {
      "name": "Local server",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "http://127.0.0.1:8080/v1" },
      "models": { "my-model": { "name": "My Model" } }
    }
  }
}
```

Anything speaking the OpenAI chat API works: llama.cpp `llama-server`, vLLM, Ollama's
OpenAI-compatible layer, a self-hosted gateway. Full layout in
[configuration.md](../configuration.md).

## Rebase note

Upstream keeps growing cloud features. Every merge must re-apply the removal as its own
commit — never revert it — so the decision stays reviewable in the history.