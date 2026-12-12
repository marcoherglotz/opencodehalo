import { createMemo } from "solid-js"
import type { LocalProject } from "@/shell/state/layout"
import type { HaloColorId } from "@opencode/ui/brand/palette"
import { HALO_COLORS, haloInk } from "@opencode/ui/brand/palette"
import {
  displayName,
  getProjectAvatarGenerated,
  getProjectAvatarSource,
  getProjectAvatarVariant,
  ProjectAvatar,
} from "@opencode/ui/project-avatar"

// The project avatar never changes while a session works: callers show `ActivityRing` at the row's trailing edge, as
// session tabs do.
export function SessionTabAvatarView(props: {
  project?: LocalProject
  directory: string
  unread: boolean
  label?: string
  /** The session's marker color: the badge becomes the halo letter badge in that color, whatever the project icon is. */
  marker?: HaloColorId
}) {
  // Memos, not consts: the marker arrives through a prop getter evaluated inside the tab's untracked Show
  // children, so reading it here is what makes the badge follow a metadata change.
  const color = createMemo(() => (props.marker ? HALO_COLORS[props.marker] : undefined))
  const haloStyle = createMemo(() => {
    const halo = color()

    return halo
      ? {
          "--halo-fire-top": halo.top,
          "--halo-fire-mid": halo.mid,
          "--halo-fire-bottom": halo.bottom,
          "--halo-ink": haloInk(halo.mid),
        }
      : undefined
  })

  return (
    <ProjectAvatar
      fallback={displayName(props.project ?? { worktree: props.directory })}
      src={color() ? undefined : getProjectAvatarSource(props.project?.id, props.project?.icon)}
      variant={color() ? "gray" : getProjectAvatarVariant(props.project?.icon?.color)}
      generated={color() ? undefined : getProjectAvatarGenerated(props.project ?? { worktree: props.directory })}
      label={props.label}
      unread={props.unread}
      style={haloStyle()}
    />
  )
}
