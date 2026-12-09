import { getFilename } from "@opencode/util/path"
import { useDialog, useDialogLayer } from "@opencode/ui/context/dialog"
import { displayName } from "@opencode/ui/project-avatar"
import { startTransition } from "solid-js"
import { createStore } from "solid-js/store"
import { useGlobal } from "@/runtime/server/runtime"
import { useLanguage } from "@/runtime/i18n/language"
import { useTabs } from "@/shell/tabs/tabs"
import { useSettings } from "@/settings/model"
import { pathKey } from "@/workspaces/path-key"
import { isProjectDirectory } from "@/workspaces/paths"
import { createAllServerSessionEntries, type CommandPaletteEntry } from "./palette"
import { CommandPaletteView } from "./dialog"

const RECENT_LIMIT = 10

/** The `"YYYY-MM-DD HH:MM"` UTC stamp of a content match as epoch milliseconds, or undefined when unparseable. */
function epochOf(stamp: string) {
  const epoch = Date.parse(stamp.replace(" ", "T") + "Z")

  return Number.isNaN(epoch) ? undefined : epoch
}

export function DialogSessionSearch() {
  const dialog = useDialog()
  const layer = useDialogLayer()
  const global = useGlobal()
  const language = useLanguage()
  const tabs = useTabs()
  const settings = useSettings()

  // Content hits of the query the sources last answered, so the synchronous local rows can carry snippets too.
  const [contentHits, setContentHits] = createStore<{ query: string; snippets: Map<string, string> }>({
    query: "",
    snippets: new Map(),
  })

  const sessions = createAllServerSessionEntries({
    includeArchived: true,
    recentLimit: RECENT_LIMIT,
    // Chat-content search answers the same debounced query as the title search. Any failure, the 503 of a server
    // without a search index included, means no content hits and the title results stand alone.
    enhance: async ({ server, ctx, entries, query, signal }) => {
      if (!query || !settings.general.searchChatContent()) return entries

      const matches = await ctx.sdk.api.session.searchContent({ query, limit: 50 }, { signal }).catch(() => [])

      if (matches.length === 0) return entries

      const snippets = new Map(matches.map((match) => [match.sessionID, match.snippet]))

      // Every server answers the same query; keep the snippets each one contributed for this query.
      setContentHits((previous) =>
        previous.query === query
          ? { query, snippets: new Map([...previous.snippets, ...snippets]) }
          : { query, snippets },
      )

      const listed = new Set(entries.map((entry) => entry.sessionID))
      const projects = ctx.projects.list()

      const contentOnly = matches
        .filter((match) => !listed.has(match.sessionID))
        .map((match): CommandPaletteEntry => {
          // No project ID on a content match, so resolve the project the way the title path falls back to: by directory.
          const directory = pathKey(match.directory)

          const project =
            projects.find((item) => pathKey(item.worktree) === directory) ??
            projects.find((item) => item.sandboxes?.some((sandbox) => pathKey(sandbox) === directory)) ??
            projects.find((item) => isProjectDirectory(item, match.directory))

          return {
            id: `session:${server}:${match.sessionID}`,
            type: "session",
            title: match.title,
            description: project ? displayName(project) : getFilename(match.directory),
            category: language.t("command.category.session"),
            directory: match.directory,
            sessionID: match.sessionID,
            server,
            project,
            updated: epochOf(match.updated),
            snippet: match.snippet,
          }
        })

      return [
        ...entries.map((entry) => {
          const snippet = entry.sessionID ? snippets.get(entry.sessionID) : undefined

          return snippet ? { ...entry, snippet } : entry
        }),
        ...contentOnly,
      ]
    },
  })

  const items = (query: string) => {
    const entries = sessions.items(query)

    if (!query) return entries

    // The local rows keep their place in the list; the snippet lands on them once the content search answers.
    return contentHits.query === query
      ? entries.map((entry) => {
          const snippet = entry.sessionID ? contentHits.snippets.get(entry.sessionID) : undefined

          return snippet ? { ...entry, snippet } : entry
        })
      : entries
  }

  const select = (item: CommandPaletteEntry | undefined) => {
    if (dialog.closing || !item?.sessionID || !item.server) return

    const { server, sessionID } = item
    const directory = item.project?.worktree ?? item.directory

    dialog.close(layer?.id)

    if (directory) global.serverCtx(server)?.projects.touch(directory)
    void startTransition(() => tabs.select(tabs.addSessionTab({ server, sessionId: sessionID })))
  }

  // Each server is its own source, so a slow or failing server never holds back or hides another's sessions.
  return (
    <CommandPaletteView
      placeholder={language.t("home.sessions.search.placeholder")}
      items={items}
      sources={sessions.sources}
      highlight={() => {}}
      select={select}
      close={() => dialog.close(layer?.id)}
      bare
      unhide={(entry) => {
        const server = entry.server
        const id = entry.sessionID

        if (!server || !id || !global.sessionPreferences.hidden(server, id)) return

        return () => {
          global.sessionPreferences.update("hidden", server, id, false)
          dialog.close(layer?.id)
        }
      }}
    />
  )
}
