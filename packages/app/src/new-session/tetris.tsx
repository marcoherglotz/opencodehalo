import { prefersReducedMotion } from "@opencode/ui/motion"
import { onCleanup, onMount } from "solid-js"
import {
  TETRIS_COLS,
  TETRIS_ROWS,
  TETRIS_TIMING,
  acceptsTetrisInput,
  createTetrisState,
  movesTetrisPiece,
  tetrisGhost,
  tetrominoCells,
  transitionTetris,
  type TetrisBoard,
  type TetrisEvent,
  type TetrisKind,
  type TetrisState,
} from "./tetris-machine"
import { PinSound } from "./pin-sound"
import type { LodgerBall } from "./wordmark"

const DISPOSE: TetrisEvent = Object.freeze({ type: "dispose" })

const LETTER_GREY = "#5a5858"

type Parts = {
  well: SVGSVGElement
  scene: SVGGElement
  back: SVGRectElement
  grid: SVGGElement
  cells: SVGGElement
  flash: SVGGElement
  ghost: SVGGElement
  piece: SVGGElement
  over: SVGTextElement
  hud: HTMLDivElement
  score: HTMLSpanElement
  level: HTMLSpanElement
  lines: HTMLSpanElement
  nextBox: SVGSVGElement
  nextG: SVGGElement
  holdBox: SVGSVGElement
  holdG: SVGGElement
  hint: HTMLSpanElement
}

/**
 * The Tetris homage. Dropping the lodger on the wordmark grows a well out of the logo; the falling pieces wear the
 * brand's fire gradient, the settled stack the logo's grey, and the lodger perches on the well's corner watching
 * the fall. All rules live in `tetris-machine`; this only draws it and feeds it input.
 */
export function NewSessionTetris(props: {
  panel: HTMLElement
  ball: LodgerBall
  sound: () => boolean
  onDone: () => void
}) {
  let well!: SVGSVGElement
  let scene!: SVGGElement
  let back!: SVGRectElement
  let grid!: SVGGElement
  let cells!: SVGGElement
  let flash!: SVGGElement
  let ghost!: SVGGElement
  let piece!: SVGGElement
  let over!: SVGTextElement
  let hud!: HTMLDivElement
  let score!: HTMLSpanElement
  let level!: HTMLSpanElement
  let linesEl!: HTMLSpanElement
  let nextBox!: SVGSVGElement
  let nextG!: SVGGElement
  let holdBox!: SVGSVGElement
  let holdG!: SVGGElement
  let hint!: HTMLSpanElement

  onMount(() =>
    onCleanup(
      mountTetris(
        props.panel,
        {
          well,
          scene,
          back,
          grid,
          cells,
          flash,
          ghost,
          piece,
          over,
          hud,
          score,
          level,
          lines: linesEl,
          nextBox,
          nextG,
          holdBox,
          holdG,
          hint,
        },
        props.ball,
        props.sound,
        props.onDone,
      ),
    ),
  )

  return (
    <div aria-hidden="true" data-slot="tetris-layer" class="pointer-events-none absolute inset-0 z-[15]">
      <svg ref={well} data-slot="tetris-well" class="absolute inset-0 size-full overflow-visible">
        <defs>
          <linearGradient id="tetris-fire" x1="0" y1="0" x2="0" y2="1" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="var(--halo-fire-top)" />
            <stop offset="0.45" stop-color="var(--halo-fire-mid)" />
            <stop offset="1" stop-color="var(--halo-fire-bottom)" />
          </linearGradient>
          <linearGradient id="tetris-fire-mini" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="var(--halo-fire-top)" />
            <stop offset="0.45" stop-color="var(--halo-fire-mid)" />
            <stop offset="1" stop-color="var(--halo-fire-bottom)" />
          </linearGradient>
        </defs>
        <g ref={scene}>
          <rect ref={back} fill="var(--v2-background-bg-base)" stroke="var(--v2-border-border-base)" rx="6" />
          <g ref={grid} opacity="0.06" stroke="var(--v2-border-border-strong)" />
          <g ref={cells} />
          <g ref={flash} />
          <g ref={ghost} />
          <g ref={piece} />
          <text ref={over} text-anchor="middle" fill="url(#tetris-fire)" class="font-mono" style={{ opacity: 0 }}>
            GAME OVER
          </text>
        </g>
      </svg>
      <div ref={hud} class="absolute inset-0 opacity-0 transition-opacity duration-300">
        <span
          ref={score}
          class="absolute right-4 top-3 font-mono text-[11px] leading-[16px] tabular-nums text-v2-text-text-faint"
        />
        <span
          ref={level}
          class="absolute right-4 top-[19px] font-mono text-[11px] leading-[16px] text-v2-text-text-faint"
        />
        <span
          ref={linesEl}
          class="absolute right-4 top-[35px] font-mono text-[11px] leading-[16px] text-v2-text-text-faint"
        />
        <svg ref={nextBox} class="absolute overflow-visible">
          <g ref={nextG} />
        </svg>
        <svg ref={holdBox} class="absolute overflow-visible">
          <g ref={holdG} />
        </svg>
        <span
          ref={hint}
          class="absolute inset-x-0 text-center font-mono text-[10px] leading-[14px] text-v2-text-text-faint opacity-60"
        >
          ← → move · Z X rotate · space drop · C hold · esc quit
        </span>
      </div>
    </div>
  )
}

function mountTetris(panel: HTMLElement, parts: Parts, ball: LodgerBall, sound: () => boolean, onDone: () => void) {
  const wrap = panel.querySelector<HTMLElement>('[data-slot="new-session-composer"]')
  const tip = panel.querySelector<HTMLElement>('[data-component="new-session-tip"]')
  const still = prefersReducedMotion()
  const view = { w: 0, h: 0 }
  const logo = { x: 0, y: 0, w: 0, h: 0 }
  const well = { x: 0, y: 0, w: 0, h: 0 }
  let cell = 20
  let state: TetrisState = createTetrisState(performance.now() / 1000)
  let raf = 0
  const tick = { type: "frame" as const, now: 0 }
  const start = ball.at()
  const written = { score: "", level: "", lines: "" }
  const pools = [parts.cells, parts.flash, parts.ghost, parts.piece, parts.nextG, parts.holdG].map(rectPool)

  // The well hangs under the wordmark, sized so it fits the panel; the enter morph grows it out of the logo.
  const layout = () => {
    const r = panel.getBoundingClientRect()
    view.w = r.width
    view.h = r.height
    const l = panel.querySelector('[data-slot="wordmark-box"]')?.getBoundingClientRect()

    if (l) {
      logo.x = l.left - r.left
      logo.y = l.top - r.top
      logo.w = l.width
      logo.h = l.height
    }

    cell = Math.max(12, Math.min(26, (view.h - logo.y - logo.h - 40) / TETRIS_ROWS))
    well.w = cell * TETRIS_COLS
    well.h = cell * TETRIS_ROWS
    well.x = (view.w - well.w) / 2
    well.y = Math.max(8, Math.min(logo.y + logo.h + 14, view.h - well.h - 8))
    parts.well.setAttribute("viewBox", `0 0 ${view.w} ${view.h}`)
    const fire = parts.well.querySelector("#tetris-fire")
    fire?.setAttribute("y1", `${well.y}`)
    fire?.setAttribute("y2", `${well.y + well.h}`)
    setBox(parts.back, { x: well.x, y: well.y, width: well.w, height: well.h })
    drawGrid()
    const miniSize = Math.max(8, well.w * 0.065)
    place(parts.nextBox, well.x + well.w + 14, well.y, miniSize * 4)
    place(parts.holdBox, well.x - 14 - miniSize * 4, well.y, miniSize * 4)
    parts.hint.style.top = `${well.y + well.h + 10}px`
    parts.over.setAttribute("x", `${well.x + well.w / 2}`)
    parts.over.setAttribute("y", `${well.y + well.h / 2}`)
    parts.over.setAttribute("font-size", `${cell * 1.1}`)
    render()
  }

  const place = (svg: SVGSVGElement, x: number, y: number, size: number) => {
    svg.setAttribute("viewBox", `0 0 ${size} ${size}`)
    svg.style.left = `${x}px`
    svg.style.top = `${y}px`
    svg.style.width = `${size}px`
    svg.style.height = `${size}px`
  }

  const drawGrid = () => {
    parts.grid.textContent = ""

    for (let col = 1; col < TETRIS_COLS; col++) {
      const line = svgLine()
      line.setAttribute("x1", `${well.x + col * cell}`)
      line.setAttribute("x2", `${well.x + col * cell}`)
      line.setAttribute("y1", `${well.y + 1}`)
      line.setAttribute("y2", `${well.y + well.h - 1}`)
      parts.grid.append(line)
    }
  }

  const frame = (ms: number) => {
    raf = 0
    const now = ms / 1000
    tick.now = now
    dispatch(tick)
    if (state.status === "disposed") return onDone()
    animate(now)
    raf = requestAnimationFrame(frame)
  }

  const animate = (now: number) => {
    if (state.status === "enter") {
      const u = still ? 1 : seg(now - state.startedAt, 0, TETRIS_TIMING.enter)
      grow(0.04 + 0.96 * easeOut(u), u)
      const perch = well.x + well.w - cell * 0.5
      ball.place(lerp(start.x, perch, easeOut(u)), lerp(start.y, well.y, easeOut(u)), ballPose(1, 0.2))
    }

    if (state.status === "exit") {
      const u = still ? 1 : seg(now - state.startedAt, 0, TETRIS_TIMING.exit)
      grow(1 - easeInOut(u) * 0.96, 1 - u)
    }

    if (state.status === "clear" && !still) {
      const flashOpacity = 0.25 + 0.75 * Math.abs(Math.sin((now - state.startedAt) * 22))

      for (const el of pools[1].peek()) el.style.opacity = `${flashOpacity}`
    }

    if (state.status === "play" || state.status === "clear" || state.status === "over") {
      const look = state.status === "play" ? pieceCentre(state) : { x: well.x + well.w / 2, y: well.y + well.h }
      const perch = { x: well.x + well.w - cell * 0.5, y: well.y - 6 }
      const pose = ballPose(Math.atan2(look.y - perch.y, look.x - perch.x), 0.2)

      if (state.status === "over") pose.squint = 0.4
      ball.place(perch.x, well.y, pose)
    }
  }

  const ballPose = (lookAngle: number, curl: number) => ({
    look: 1,
    lookAngle,
    stretch: 0,
    angle: 0,
    squint: 1,
    curl,
  })

  // The whole well scales toward the logo's centre, for the grow-out-of-the-logo entrance and the collapse back.
  const grow = (scale: number, opacity: number) => {
    const cx = logo.x + logo.w / 2
    const cy = logo.y + logo.h / 2
    parts.scene.setAttribute("transform", `translate(${cx} ${cy}) scale(${scale}) translate(${-cx} ${-cy})`)
    parts.scene.style.opacity = `${opacity}`
  }

  const pieceCentre = (s: Extract<TetrisState, { status: "play" }>) => {
    const cells = tetrominoCells(s.kind, s.rot)
    let cx = 0
    let cy = 0

    for (const [dx, dy] of cells) {
      cx += dx
      cy += dy
    }

    return { x: well.x + (s.x + cx / cells.length + 0.5) * cell, y: well.y + (s.y + cy / cells.length + 0.5) * cell }
  }

  const dispatch = (event: TetrisEvent) => {
    const prev = state
    state = transitionTetris(state, event)
    if (state === prev) return

    if (prev.status === "play" && state.status === "play" && prev.board !== state.board && sound())
      PinSound.bounce(well.x + well.w / 2, view.w, 2600)

    if (prev.status === "play" && state.status === "clear" && sound()) PinSound.sweep({ duration: 0.35, columns: 117 })

    if (state.status === "over" && prev.status !== "over" && sound())
      PinSound.sweep({ duration: 0.9, columns: 117, reverse: true })

    if (state.status === "exit" && prev.status !== "exit") finish()
    render()
  }

  // The lodger hops home and the composer comes back while the well collapses into the logo.
  const finish = () => {
    ball.done()
    parts.hud.style.opacity = "0"

    if (wrap) {
      wrap.style.opacity = ""
      wrap.style.pointerEvents = ""
      wrap.inert = false
    }

    if (tip) tip.style.opacity = ""
  }

  const render = () => {
    const board = "board" in state ? state.board : undefined
    drawBoard(board)
    drawPiece(board)
    drawFlash()
    drawHud()
    parts.over.style.opacity = state.status === "over" || state.status === "exit" ? "1" : "0"
  }

  const drawBoard = (board: TetrisBoard | undefined) => {
    let n = 0
    if (board) for (const row of board) for (const c of row) if (c) n++
    const rects = pools[0](n)
    let i = 0
    if (!board) return

    for (let row = 0; row < TETRIS_ROWS; row++)
      for (let col = 0; col < TETRIS_COLS; col++)
        if (board[row][col]) {
          setBox(rects[i], cellBox(well.x + col * cell, well.y + row * cell, cell))
          rects[i].setAttribute("fill", LETTER_GREY)
          i++
        }
  }

  const drawPiece = (board: TetrisBoard | undefined) => {
    if (state.status !== "play" || !board) {
      pools[2](0)

      return pools[3](0)
    }

    const active = state
    const g = tetrisGhost(active)
    const cells = tetrominoCells(active.kind, active.rot)
    const ghosts = pools[2](cells.length)
    const actives = pools[3](cells.length)
    cells.forEach(([dx, dy], i) => {
      setBox(ghosts[i], cellBox(well.x + (g.x + dx) * cell, well.y + (g.y + dy) * cell, cell))
      ghosts[i].setAttribute("fill", "none")
      ghosts[i].style.stroke = "var(--halo-fire-accent)"
      ghosts[i].setAttribute("stroke-width", "1.5")
      ghosts[i].style.opacity = "0.35"
      setBox(actives[i], cellBox(well.x + (active.x + dx) * cell, well.y + (active.y + dy) * cell, cell))
      actives[i].setAttribute("fill", "url(#tetris-fire)")
    })
  }

  const drawFlash = () => {
    if (state.status !== "clear") return pools[1](0)
    const rects = pools[1](state.rows.length)
    state.rows.forEach((row, i) => {
      setBox(rects[i], {
        x: well.x + 1,
        y: well.y + row * cell + 1,
        width: well.w - 2,
        height: cell - 2,
        rx: cell * 0.18,
      })
      rects[i].setAttribute("fill", "url(#tetris-fire)")
    })
  }

  const drawHud = () => {
    const scoreText = "score" in state ? `${state.score}`.padStart(5, "0") : ""

    if (scoreText !== written.score) {
      written.score = scoreText
      parts.score.textContent = scoreText
    }

    const levelText = "level" in state ? `LV ${state.level}` : ""
    const linesText = "lines" in state ? `${state.lines} LINES` : ""

    if (levelText !== written.level) {
      written.level = levelText
      parts.level.textContent = levelText
    }

    if (linesText !== written.lines) {
      written.lines = linesText
      parts.lines.textContent = linesText
    }

    drawMini(
      parts.nextG,
      pools[4],
      "queue" in state && state.queue.length ? state.queue[0] : null,
      "url(#tetris-fire-mini)",
      1,
    )
    drawMini(
      parts.holdG,
      pools[5],
      "hold" in state ? state.hold : null,
      LETTER_GREY,
      "canHold" in state && !state.canHold ? 0.35 : 1,
    )
  }

  const drawMini = (g: SVGGElement, p: RectPool, kind: TetrisKind | null, fill: string, opacity: number) => {
    g.style.opacity = `${opacity}`
    if (!kind) return p(0)
    const size = Math.max(8, well.w * 0.065)
    const cells = tetrominoCells(kind, 0)
    const rects = p(cells.length)
    cells.forEach(([dx, dy], i) => {
      setBox(rects[i], cellBox(dx * size + 1, dy * size + 1 + size * 0.5, size))
      rects[i].setAttribute("fill", fill)
    })
  }

  const cellBox = (x: number, y: number, size: number) => ({
    x: x + size * 0.06,
    y: y + size * 0.06,
    width: size * 0.88,
    height: size * 0.88,
    rx: size * 0.18,
  })

  const onKey = (event: KeyboardEvent) => {
    if (event.type !== "keydown") return
    const now = performance.now() / 1000

    if (event.key === "Escape") {
      if (!acceptsTetrisInput(state)) return
      dispatch({ type: "quit", now })
      event.preventDefault()
      event.stopPropagation()

      return
    }

    if (!movesTetrisPiece(state)) return
    const type =
      event.key === "ArrowLeft" || event.key === "a"
        ? "left"
        : event.key === "ArrowRight" || event.key === "d"
          ? "right"
          : event.key === "ArrowDown" || event.key === "s"
            ? "soft"
            : event.key === "ArrowUp" || event.key === "x" || event.key === "X"
              ? "cw"
              : event.key === "z" || event.key === "Z"
                ? "ccw"
                : event.key === "c" || event.key === "C" || event.key === "Shift"
                  ? "hold"
                  : event.key === " "
                    ? "hard"
                    : undefined

    if (!type) return
    dispatch({ type, now })
    event.preventDefault()
    event.stopPropagation()
  }

  layout()
  parts.hud.style.opacity = "1"
  grow(still ? 1 : 0.04, still ? 1 : 0)

  if (wrap) {
    if (wrap.contains(document.activeElement) && document.activeElement instanceof HTMLElement)
      document.activeElement.blur()
    wrap.style.transition = "opacity 160ms ease-out"
    wrap.style.opacity = "0"
    wrap.style.pointerEvents = "none"
    wrap.inert = true
  }

  if (tip) {
    tip.style.transition = "opacity 200ms ease-out"
    tip.style.opacity = "0"
  }

  const resize = new ResizeObserver(layout)
  resize.observe(panel)
  window.addEventListener("keydown", onKey, { capture: true })
  raf = requestAnimationFrame(frame)

  return () => {
    dispatch(DISPOSE)
    cancelAnimationFrame(raf)
    resize.disconnect()
    window.removeEventListener("keydown", onKey, { capture: true })

    if (wrap) {
      wrap.style.opacity = ""
      wrap.style.transition = ""
      wrap.style.pointerEvents = ""
      wrap.inert = false
    }

    if (tip) {
      tip.style.opacity = ""
      tip.style.transition = ""
    }
  }
}

type RectPool = ((n: number) => SVGRectElement[]) & { peek: () => SVGRectElement[] }

const svgRect = () => document.createElementNS("http://www.w3.org/2000/svg", "rect")

const svgLine = () => document.createElementNS("http://www.w3.org/2000/svg", "line")

const setBox = (el: SVGRectElement, box: Record<string, number>) => {
  for (const key in box) el.setAttribute(key, `${box[key]}`)
}

/** A growable pool of SVG rects in one group; calling it with n shows and returns the first n, hiding the rest. */
const rectPool = (g: SVGGElement): RectPool => {
  const rects: SVGRectElement[] = []
  const take = ((n: number) => {
    while (rects.length < n) rects.push(g.appendChild(svgRect()))
    rects.forEach((el, i) => (el.style.display = i < n ? "" : "none"))

    return rects.slice(0, n)
  }) as RectPool
  take.peek = () => rects

  return take
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

const seg = (t: number, from: number, to: number) => Math.max(0, Math.min(1, (t - from) / (to - from)))

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3)

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
