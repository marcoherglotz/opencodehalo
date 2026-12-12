import { createMemo } from "solid-js"
import type { LocalProject } from "@/shell/state/layout"
import type { HaloColorId } from "@opencode/ui/brand/palette"
import {
  displayName,
  getProjectAvatarGenerated,
  getProjectAvatarSource,
  getProjectAvatarVariant,
  ProjectAvatar,
} from "@opencode/ui/project-avatar"
import { markerHaloStyle } from "@/session/session-marker"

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
  // A memo, not a const: the marker arrives through a prop getter evaluated inside the tab's untracked Show
  // children, so reading it here is what makes the badge follow a metadata change.
  const haloStyle = createMemo(() => markerHaloStyle(props.marker))

  return (
    <ProjectAvatar
      fallback={displayName(props.project ?? { worktree: props.directory })}
      src={props.marker ? undefined : getProjectAvatarSource(props.project?.id, props.project?.icon)}
      variant={props.marker ? "gray" : getProjectAvatarVariant(props.project?.icon?.color)}
      generated={props.marker ? undefined : getProjectAvatarGenerated(props.project ?? { worktree: props.directory })}
      label={props.label}
      unread={props.unread}
      style={haloStyle()}
    />
  )
}
