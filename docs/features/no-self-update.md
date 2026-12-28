# No self-update

The fork's binary never phones home. There is no `opencode upgrade`, no update check, no
update prompt, no dialog — and the `electron-updater` dependency is gone entirely.

## What was removed

- the `upgrade` command and its service plumbing,
- update checks and the prompts/dialogs they drive,
- the `electron-updater` dependency,
- the update-notification feature (and its config surface) in the Rust mirror.

## Why

A coding agent that runs your code should not also be a channel for someone else's
release schedule. You install a version; you keep that version until you decide to change
it — by rebuilding from source or by pulling a new build.

## Rebase note

Upstream has not re-added an updater since the fork's base, but any future merge must keep
it out: the removal is re-applied as its own commit after every rebase (see
[updating.md](../updating.md)).