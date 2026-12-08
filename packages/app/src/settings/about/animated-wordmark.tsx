import { createEffect, For, on, onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { prefersReducedMotion } from "@opencode/ui/motion"

// The about-page easter egg: "opencode halo" in the blocky brand font. Grey letters
// scramble in place; "halo" (slots 9-12) keeps the brand fire gradient like the wordmark.
const GRAY = ["o", "p", "e", "n", "c", "d"] as const
const HALO = ["h", "a", "l", "o"] as const
const target = ["o", "p", "e", "n", "c", "o", "d", "e", " ", "h", "a", "l", "o"] as const
const HALO_FROM = 9

const pool = (index: number) => (index >= HALO_FROM ? HALO : GRAY)

export function AnimatedWordmark(props: { active: boolean }) {
  const [state, setState] = createStore<{ letters: (typeof target)[number][] }>({ letters: [...target] })
  const timers = new Set<ReturnType<typeof setTimeout>>()

  createEffect(
    on(
      () => props.active,
      (active) => {
        timers.forEach(clearTimeout)
        timers.clear()

        if (!active || prefersReducedMotion()) {
          setState("letters", [...target])

          return
        }

        const starts = target.map((_, index) => pool(index)[Math.floor(Math.random() * pool(index).length)])
        const settles = target.map(() => 6 + Math.floor(Math.random() * 8))
        const last = Math.max(...settles)
        setState("letters", starts)

        Array.from({ length: last }, (_, index) => index + 1).forEach((tick) => {
          const timer = setTimeout(() => {
            setState(
              "letters",
              target.map((letter, index) =>
                tick >= settles[index] ? letter : pool(index)[Math.floor(Math.random() * pool(index).length)],
              ),
            )
            timers.delete(timer)
          }, tick * 75)

          timers.add(timer)
        })
      },
    ),
  )

  onCleanup(() => timers.forEach(clearTimeout))

  return (
    <svg class="settings-about-wordmark" viewBox="0 0 384 42" aria-hidden="true">
      <defs>
        <linearGradient id="settings-about-fire" x1="0" y1="0" x2="0" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0" stop-color="var(--halo-fire-top)" />
          <stop offset="0.45" stop-color="var(--halo-fire-mid)" />
          <stop offset="1" stop-color="var(--halo-fire-bottom)" />
        </linearGradient>
        <symbol id="settings-about-letter-o" viewBox="0 0 24 42">
          <path class="settings-about-letter-shadow" d="M18 30H6V18H18V30Z" />
          <path d="M18 12H6V30H18V12ZM24 36H0V6H24V36Z" />
        </symbol>
        <symbol id="settings-about-letter-p" viewBox="0 0 24 42">
          <path class="settings-about-letter-shadow" d="M18 30H6V18H18V30Z" />
          <path d="M6 30H18V12H6V30ZM24 36H6V42H0V6H24V36Z" />
        </symbol>
        <symbol id="settings-about-letter-e" viewBox="0 0 24 42">
          <path class="settings-about-letter-shadow" d="M24 24V30H6V24H24Z" />
          <path d="M24 24H6V30H24V36H0V6H24V24ZM6 18H18V12H6V18Z" />
        </symbol>
        <symbol id="settings-about-letter-n" viewBox="0 0 24 42">
          <path class="settings-about-letter-shadow" d="M18 36H6V18H18V36Z" />
          <path d="M18 12H6V36H0V6H18V12ZM24 36H18V12H24V36Z" />
        </symbol>
        <symbol id="settings-about-letter-c" viewBox="0 0 24 42">
          <path class="settings-about-letter-shadow" d="M24 30H6V18H24V30Z" />
          <path d="M24 12H6V30H24V36H0V6H24V12Z" />
        </symbol>
        <symbol id="settings-about-letter-d" viewBox="0 0 24 42">
          <path class="settings-about-letter-shadow" d="M18 30H6V18H18V30Z" />
          <path d="M18 12H6V30H18V12ZM24 36H0V6H18V0H24V36Z" />
        </symbol>
        {/* "h", "a" and "l" follow the halo glyphs of the brand wordmark (taller than the grey row). */}
        <symbol id="settings-about-letter-h" viewBox="0 0 24 42">
          <path class="settings-about-letter-shadow" d="M18.03 35.86H6.01V11.86H18.03V35.86Z" />
          <path d="M18.03 11.86H6.01L5.94 35.86H18.03ZM24.04 35.86H0V0H6.01V5.86H24.04Z" />
        </symbol>
        <symbol id="settings-about-letter-a" viewBox="0 0 24 42">
          <path class="settings-about-letter-shadow" d="M18.03 30.14H6.01V24.14H18.03V30.14Z" />
          <path d="M18.03 30.14V24.14L6.01 24.14V30.14ZM0 18.14H6.01L9.02 18.14L13.52 18.14L18.03 18.14V12.14L0 12.14V6.14H6.01L12.02 6.14L18.03 6.14L24.04 6.14V36.14H0V31.64V27.14V24.14Z" />
        </symbol>
        <symbol id="settings-about-letter-l" viewBox="0 0 24 42">
          <path d="M6.01 12.23V18.23ZM6.01 24.23V30.23H24.05V36.23H0V0H6.01Z" />
        </symbol>
      </defs>
      <For each={state.letters}>
        {(letter, index) => (
          <Show when={letter !== " "}>
            <use
              href={`#settings-about-letter-${letter}`}
              x={index() * 30}
              width="24"
              height="42"
              fill={index() >= HALO_FROM ? "url(#settings-about-fire)" : undefined}
            />
          </Show>
        )}
      </For>
    </svg>
  )
}
