import { cellColor, fit, wordmark } from "../logo"
import { currentHaloFireRows } from "../brand/halo"

const reset = "\x1b[0m"
const bold = "\x1b[1m"
const dim = "\x1b[90m"

// The epilogue is written to plain stdout, so the wordmark carries its own truecolour escapes.
function ansi(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16)
  return `\x1b[38;2;${(value >> 16) & 255};${(value >> 8) & 255};${value & 255}m`
}

function banner(pad: string) {
  const variant = fit(process.stdout.columns ?? 80) ?? "mark"
  const fire = currentHaloFireRows()
  return wordmark(variant).map((row, index) => {
    let line = pad
    for (const cell of row) line += cell === " " ? " " : `${ansi(cellColor(cell, index, fire))}█${reset}`
    return line
  })
}

export type SessionEpilogue = { readonly title: string; readonly sessionID?: string }

// Printed after the TUI closes.
export function epilogue(input: { readonly session?: SessionEpilogue }) {
  if (!input.session) return
  const row = (label: string, value: string) => `  ${dim}${label.padEnd(10, " ")}${reset}${bold}${value}${reset}`
  return [
    ...banner("  "),
    "",
    row("Session", input.session.title),
    row("Continue", `opencode -s ${input.session.sessionID}`),
    "",
  ].join("\n")
}
