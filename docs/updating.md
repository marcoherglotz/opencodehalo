# Updating: how the fork tracks upstream

OpenCodeHalo is a rebase-maintained fork of [OpenCode](https://github.com/anomalyco/opencode).
The fork branch (`dev-local`) carries the fork-owned commits on top of an upstream release
tag; it is rebased onto new upstream tags rather than merged, so the history stays linear
and every fork decision stays reviewable.

## The procedure

1. **Fetch upstream** and add it as a remote (`git remote add upstream
   https://github.com/anomalyco/opencode.git`).
2. **Rebase in a worktree**, never in a dirty tree: check the fork branch out at the new
   upstream tag's base and replay the fork commits (`git rebase --onto <new-tag> <old-base>
   dev-local`).
3. **Regenerate, never hand-merge** generated artifacts: the SDK/client generated types,
   `bun.lock`, and the cli-rs parity fixtures. Upstream churns these heavily; a hand-merged
   generated file is a bug waiting for the next release.
4. **Re-apply the removals as their own commits.** Upstream keeps growing cloud features,
   the self-update channel and promotional content; every rebase must re-remove them:
   - the cloud provider catalog / models.dev integration,
   - the self-update command and update checks,
   - tips/promo toasts, upsell UI and promo i18n keys (all locales).
   Keeping each removal in its own commit is what makes the rebase reviewable.
5. **Run the acceptance checklist** — [README-HALO.md](../README-HALO.md) §1 is the item-by
   -item test: every fork feature verified present and working after the rebase, plus the
   test suites (app, TUI, server, core, components) and typecheck.
6. **Log the outcome** in the acceptance log (README-HALO §4): what was replayed, what was
   regenerated, which removals were re-applied as which commits, inherited test failures
   triaged against the pre-rebase baseline.

## Why rebase and not merge

- The fork's removals (no cloud, no ads, no updater) touch the same files upstream keeps
  changing — a merge would bury the re-removal inside a merge commit; a rebase keeps it a
  clean commit on top.
- The linear history makes "which upstream release are we on" unambiguous.
- Fork-owned files (voice stack, media tools, LoRA Studio, brand assets) are untouched
  upstream and survive mechanically; the risk lives at the integration points — the run
  loop, the composer, the timeline, i18n locales, the generated clients. README-HALO §3
  maps those zones.

## Current status

The fork branch is rebased onto upstream **v2.5.1** (2026-12-28): 146 fork commits
replayed, generated artifacts regenerated, the cloud and self-update removals re-applied
as dedicated commits, all §1 features accepted item by item. The full log is
[README-HALO.md §4.1](../README-HALO.md).