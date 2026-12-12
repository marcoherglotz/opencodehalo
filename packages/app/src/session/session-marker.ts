import type { SessionMetadata } from "@opencode/client/promise"
import { HALO_COLORS, haloInk, isHaloColorId, type HaloColorId } from "@opencode/ui/brand/palette"

/**
 * The session metadata key that carries a session's tab marker color. It is durable session metadata, so the choice
 * follows the session across reloads, devices and forks, and survives a change of the instance's halo color.
 */
export const SESSION_MARKER_KEY = "halo.marker"

/** The marker color the metadata carries, or undefined when the session follows the instance color. */
export function readSessionMarker(metadata: SessionMetadata | undefined): HaloColorId | undefined {
  const value = metadata?.[SESSION_MARKER_KEY]

  return typeof value === "string" && isHaloColorId(value) ? value : undefined
}

/**
 * The metadata record with the marker set, or cleared when color is undefined. An update replaces the whole record on
 * the server, so the write merges into the current one and every other key survives.
 */
export function withSessionMarker(
  metadata: SessionMetadata | undefined,
  color: HaloColorId | undefined,
): SessionMetadata {
  const next: SessionMetadata = { ...metadata }

  if (color === undefined) delete next[SESSION_MARKER_KEY]
  else next[SESSION_MARKER_KEY] = color

  return next
}

/**
 * The inline style that paints a letter badge with the marker's halo gradient and its contrast ink, the way the
 * brand surface paints it. Undefined without a marker, which leaves the badge on the instance color.
 */
export function markerHaloStyle(marker: HaloColorId | undefined) {
  const halo = marker ? HALO_COLORS[marker] : undefined

  return halo
    ? {
        "--halo-fire-top": halo.top,
        "--halo-fire-mid": halo.mid,
        "--halo-fire-bottom": halo.bottom,
        "--halo-ink": haloInk(halo.mid),
      }
    : undefined
}