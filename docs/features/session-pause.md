# Session pause at step boundaries

A pause that respects the work in flight: it finishes the running step, holds the session
with its memory intact, and frees the execution slot. **Stop keeps its old meaning** — the
two never blur into one button that sometimes loses work.

## Semantics

- **Pause** finishes the current step, then holds. The session keeps its memory; the
  execution slot is freed for other sessions.
- **Stop** remains what it always was: end it now.
- A durable `paused` column plus `session.execution.paused` / `session.execution.resumed`
  events make the state survive a server restart.
- Experimental pause/resume endpoints are gated by the `session_pause` flag.

## Surfaces

- **TUI:** the ESC escalation holds at the step boundary; `ctrl+shift+p` releases the hold.
  Mirrored into mini mode.
- **WebUI:** the stop button pauses on the first click; a second click inside 400 ms stops.
  Resume later with the resume control; resume wins over a stale stopping flag when held.
  New prompts auto-resume a held session.

## Files

- `packages/core/src/session/execution.ts`, `session/runner/` — the hold at step boundaries
- `packages/core/src/session/execution/restart.ts` — restart recovery
- the experimental pause/resume endpoints in `packages/server`
- composer/timeline button semantics in `packages/app`

## Rebase note

The run loop is upstream-owned territory — the pause hold, the events and the restart
recovery are the fork's largest integration surface and get verified item by item after
every rebase (acceptance checklist, README-HALO §4).