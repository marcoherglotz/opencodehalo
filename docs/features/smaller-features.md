# Smaller features

The features that do not need a chapter each but deserve a paragraph.

## Jump-to-previous-prompt

A button above the timeline mirroring jump-to-latest: it anchors to the nearest loaded user
prompt above the viewport (reusing the reveal anchor so unmeasured rows cannot shift the
landing), detaches the follow machine first, and scrolls to the top — paging older history —
when no loaded prompt is above.

## ZIP attachments

A dropped or picked `.zip` is expanded in the composer (`@zip.js/zip.js`); recognized
entries become attachments. 64 MiB caps both ways; unsafe entries (traversal, symlinks)
are skipped.

## Per-message stats

Duration plus prompt/generation tokens-per-second on the response footer, per-thought
tok/s in expanded reasoning — visible on touch devices too.

## Branded web shell

The web shell is branded and served as OpenCodeHalo (title, icons, manifest — see
[branding.md](branding.md)).