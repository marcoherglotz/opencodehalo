# Chat-content search

Session search matches **message text**, not only titles — in the app and the TUI, with a
settings toggle that defaults to on.

## How it works

The core is `SessionSearch.lastMatches` (+ `makeLineSnippet`) in
`packages/core/src/session/search.ts`: the newest hit per session, a `\n`-separated snippet
of the match line ± one line, long lines cut around the match. Served by
`GET /api/session/search` (`session.searchContent`, `packages/server/src/handlers/session.ts`);
it answers 503 while the FTS index is unavailable, and every client degrades silently to
title-only search.

## App

- Toggle `general.searchChatContent` (Settings → General, default on).
- Both search surfaces merge content hits: the Ctrl+K palette
  (`shell/commands/session-search.tsx`) and the session-overview search
  (`home/sessions/search.ts` + `view.tsx`), which shows the snippet under the title and
  lists sessions whose title does not match.
- The query is highlighted (bold, brighter, accent chip) in title and snippet —
  `SearchHighlight` takes an optional `query` prop for use outside a `SearchList`.

## TUI

`session.search_chat_content` in the cli.json session section (default true), merged into
`dialog-session-list.tsx` with the snippet as row detail; mirrored in the Rust config
parity layer (`cli-rs/crates/local/src/cli_config.rs`).

## Enabling it

The feature rides the `sqlite_fts` flag; the dev channel does not default flags on, so set
`experimental.sqlite_fts: true` in `opencode.json` explicitly.

## Tests

- `packages/core/test/session-search.test.ts`
- `packages/server/test/session-content-search.test.ts`
- `packages/tui/test/cli/tui/dialog-session-list-content-search.test.tsx`

## Rebase note

`home/sessions/search.ts`/`view.tsx` and `shell/commands/session-search.tsx` are
upstream-churn areas; after a rebase verify the merge logic in both app surfaces and the
TUI (content hits appear, snippet renders, 503 falls back silently).