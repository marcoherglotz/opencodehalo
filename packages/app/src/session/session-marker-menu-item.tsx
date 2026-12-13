import { createMemo, For, Show } from "solid-js"
import type { SessionInfo } from "@opencode/client/promise"
import { Menu } from "@opencode/ui/menu"
import { HALO_COLORS, haloColorIds, isHaloColorId } from "@opencode/ui/brand/palette"
import { useLanguage } from "@/runtime/i18n/language"
import { ServerConnection } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { showToast } from "@/shell/notifications/toast"
import { readSessionMarker, withSessionMarker } from "./session-marker"

/**
 * The marker color submenu of a session's tab menu: paints this session's letter badge with one halo color instead of
 * the instance color, whatever the project's own icon is. The choice is durable session metadata, so it survives
 * reloads, other devices and a later change of the instance color; the first item returns the tab to the instance
 * color.
 */
export function SessionMarkerMenuItem(props: { server: ServerConnection.Key; session: SessionInfo | undefined }) {
  const language = useLanguage()

  const global = useGlobal()

  const session = createMemo(() => {
    const snapshot = props.session

    return snapshot ? (global.serverCtx(props.server)?.data.session.get(snapshot.id) ?? snapshot) : undefined
  })

  const current = createMemo(() => readSessionMarker(session()?.metadata))

  const select = (value: string) => {
    const ctx = global.serverCtx(props.server)

    const sessionInfo = session()

    if (!ctx || !sessionInfo) return

    const metadata = withSessionMarker(sessionInfo.metadata, isHaloColorId(value) ? value : undefined)

    void ctx.sdk.api.session
      .update({ sessionID: sessionInfo.id, metadata })
      .then(() => {
        // Lists read the index caches and the session store, and a metadata event only reaches a session the store
        // already knows. Remembering the new record repaints every surface that shows the session — home rows,
        // inbox cards and tabs alike — without waiting for a refetch.
        ctx.data.session.remember({ ...(ctx.data.session.get(sessionInfo.id) ?? sessionInfo), metadata })
      })
      .catch((error: unknown) =>
        showToast({
          variant: "error",
          title: language.t("common.requestFailed"),
          description: error instanceof Error ? error.message : undefined,
        }),
      )
  }

  return (
    <Show when={session()}>
      <Menu.Sub gutter={4} overflowPadding={16} overlap>
        <Menu.SubTrigger class="[&_[data-slot=menu-v2-item-chevron]]:text-v2-icon-icon-muted">
          <span>{language.t("session.marker.color")}</span>
        </Menu.SubTrigger>
        <Menu.Portal>
          <Menu.SubContent
            class="w-max min-w-[172px] max-w-[calc(100vw-32px)]"
            aria-label={language.t("session.marker.color")}
          >
            <Menu.RadioGroup value={current() ?? ""} onChange={select}>
              <Menu.RadioItem value="">{language.t("session.marker.color.instance")}</Menu.RadioItem>
              <For each={haloColorIds}>
                {(id) => (
                  <Menu.RadioItem value={id}>
                    <span
                      aria-hidden="true"
                      class="size-3 shrink-0 rounded-full border border-v2-border-border-base"
                      style={{
                        background: `linear-gradient(180deg, ${HALO_COLORS[id].top} 0%, ${HALO_COLORS[id].mid} 45%, ${HALO_COLORS[id].bottom} 100%)`,
                      }}
                    />
                    <span class="min-w-0 truncate">{language.t(`settings.general.row.haloColor.color.${id}`)}</span>
                  </Menu.RadioItem>
                )}
              </For>
            </Menu.RadioGroup>
          </Menu.SubContent>
        </Menu.Portal>
      </Menu.Sub>
    </Show>
  )
}