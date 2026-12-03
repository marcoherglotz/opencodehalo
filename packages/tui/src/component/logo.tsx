import { RGBA } from "@opentui/core"
import { For } from "solid-js"
import { useTerminalDimensions } from "@opentui/solid"
import { useTheme } from "../context/theme"
import { tint } from "../theme/color"
import { brand, fit, wordmark } from "../logo"

// The brand gradient is vertical, so each wordmark row carries its own fire colour.
const fire = brand.fire.map((hex) => RGBA.fromHex(hex))

/** Groups a row into runs of one cell kind, so a row costs a few renderables instead of 118. */
function runs(row: string) {
  const out: { cell: string; text: string }[] = []
  for (const cell of row) {
    const last = out[out.length - 1]
    if (last?.cell === cell) last.text += cell
    else out.push({ cell, text: cell })
  }
  return out
}

export function Logo() {
  const theme = useTheme()
  const dimensions = useTerminalDimensions()
  const shadow = () => tint(theme.background.base, theme.text.base, 0.25)
  const rows = () => {
    const variant = fit(dimensions().width)
    return variant === undefined || dimensions().height < 12 ? [] : wordmark(variant)
  }

  // Grey ink and counter shadow follow the theme so the wordmark survives light themes; the
  // fire gradient is the fork's signature and stays fixed.
  const color = (cell: string, row: number) =>
    cell === "S" ? shadow() : cell === "F" ? (fire[row] ?? fire[fire.length - 1]) : theme.text.base

  return (
    <box>
      <For each={rows()}>
        {(row, index) => (
          <box flexDirection="row">
            <For each={runs(row)}>
              {(run) => (
                <text fg={color(run.cell, index())} selectable={false}>
                  {run.cell === " " ? run.text : "█".repeat(run.text.length)}
                </text>
              )}
            </For>
          </box>
        )}
      </For>
    </box>
  )
}
