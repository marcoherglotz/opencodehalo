# Native media tools

Three fork-owned tools that turn the agent's model access into native capabilities — plus
the inline-image flow that shows generated pictures directly in the chat.

## `ocr_document`

`packages/core/src/tool/plugin/ocr-document.ts` — PDFs and images become Markdown through
any vision chat model:

- PDFs are rasterized with host Python + PyMuPDF, 2 pages per request, 6 pages per call,
- output lands beside the source as `<name>.ocr.md`,
- `Generate.text` gained `images`/`maxTokens`/`temperature` for this.

## `generate_embedding`

`packages/core/src/tool/plugin/generate-embedding.ts` — 1–32 texts per call, vectors
written to `embeddings/<date>-<slug>.json`. Built on `Generate.embeddings` +
`ModelResolver.resolveEmbedding` + the experimental embedding route. Byte-identical to a
direct `/v1/embeddings` call (the acceptance checklist verifies exactly that).

## Inline generated images

`packages/core/src/tool/plugin/image-generate.ts` + the session timeline + restart
recovery: a finished generation posts a completion notice whose metadata carries the
picture (`metadata.image`/`imageMime`, ≤ 8 MiB), and both timelines render it inline — the
picture is in the chat, not a path to go fetch. The notice is pinned to `separate` so it
cannot hide inside a collapsed activity group.

## Files

- `packages/core/src/tool/plugin/ocr-document.ts`
- `packages/core/src/tool/plugin/generate-embedding.ts`
- `packages/core/src/tool/plugin/image-generate.ts`
- `packages/core/src/generate.ts` (`Generate.text` extensions, `Generate.embeddings`)
- `packages/core/src/model-resolver.ts` (`resolveEmbedding`)

## Rebase note

Upstream 2.4.2 moved `generate_image`/`generate_video` into Code Mode; the inline-display
flow must be re-anchored onto that route during a rebase, not dropped. The timeline's
`generatedImage` gate accepts both `generate_image` and `lora-studio` notices and must keep
doing so.