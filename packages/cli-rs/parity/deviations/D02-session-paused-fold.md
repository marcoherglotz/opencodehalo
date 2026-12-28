# D02: the fold of `session.execution.paused`

**TypeScript.** The fork's session pause at step boundaries (README-HALO §1.9) adds
`session.execution.paused` and `session.execution.resumed` to the event API. Folding
`session.execution.paused` marks the session `paused: true`; the flag rides along in the session info
and the pause endpoint answers with it.

**Rust.** The native mirror decodes both events — they are in the generated `V2Event` — but the store
fold has no arm for them, so the session's `paused` stays unset. The native TUI does not draw a pause
state either.

**Reason.** The fork maintains the Rust mirror minimally: its cli-rs commits cover the search config
leaf and the catalog removal, never the pause feature, which lives in the TypeScript app and TUI. The
F.7 fold oracle compares the two folds field by field, so the one field the fork's feature adds is
recorded here instead of back-porting the feature into a mirror that does not deploy.

**Reach.** Only the F.7 fold oracle (`parity/fixtures/F.7/folds.json`, case
`session.execution.paused@loaded`, field `sessions.ses_a`). Nothing in the native CLI or TUI reads
the flag, so the deviation is invisible at runtime.