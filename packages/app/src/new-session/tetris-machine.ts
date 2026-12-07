export const TETRIS_COLS = 10
export const TETRIS_ROWS = 20

// Phase lengths in seconds, shared with the animations that fill them.
export const TETRIS_TIMING = { enter: 0.6, clear: 0.5, over: 1.6, exit: 1 } as const

// Index = lines cleared at once; multiplied by the level.
export const TETRIS_SCORES = [0, 40, 100, 300, 500] as const

export type TetrisKind = "I" | "O" | "T" | "S" | "Z" | "J" | "L"
export type TetrisCell = TetrisKind | null
export type TetrisBoard = readonly (readonly TetrisCell[])[] // TETRIS_ROWS rows of TETRIS_COLS, row 0 is the top
export type TetrisExit = "over" | "quit"

/**
 * A game of tetris, held in a plain variable by the frame loop and replaced whole, never in a Solid store. Each timed
 * phase counts from `startedAt`, in the frame loop's clock (seconds). The active piece is a `kind` in a `rot`ation
 * inside a 4x4 box whose top-left cell sits at (`x`, `y`); `bag` holds the kinds the 7-bag randomizer still owes.
 */
export type TetrisState =
  | { readonly status: "enter"; readonly startedAt: number; readonly seed: number }
  | {
      readonly status: "play"
      readonly board: TetrisBoard
      readonly kind: TetrisKind
      readonly rot: number
      readonly x: number
      readonly y: number
      readonly queue: readonly TetrisKind[]
      readonly bag: readonly TetrisKind[]
      readonly hold: TetrisKind | null
      readonly canHold: boolean
      readonly seed: number
      readonly score: number
      readonly lines: number
      readonly level: number
      readonly dropAt: number
    }
  | {
      readonly status: "clear"
      readonly startedAt: number
      readonly board: TetrisBoard
      readonly rows: readonly number[]
      readonly queue: readonly TetrisKind[]
      readonly bag: readonly TetrisKind[]
      readonly hold: TetrisKind | null
      readonly canHold: boolean
      readonly seed: number
      readonly score: number
      readonly lines: number
      readonly level: number
      readonly dropAt: number
    }
  | {
      readonly status: "over"
      readonly startedAt: number
      readonly board: TetrisBoard
      readonly score: number
      readonly lines: number
      readonly level: number
    }
  | {
      readonly status: "exit"
      readonly startedAt: number
      readonly kind: TetrisExit
      readonly board: TetrisBoard
      readonly score: number
    }
  // The exit morph finished or the game unmounted.
  | { readonly status: "disposed" }

export type TetrisEvent =
  // The frame loop reuses one event object, so `now` is writable.
  | { readonly type: "frame"; now: number }
  | { readonly type: "left"; now: number }
  | { readonly type: "right"; now: number }
  | { readonly type: "ccw"; now: number }
  | { readonly type: "cw"; now: number }
  | { readonly type: "soft"; now: number }
  | { readonly type: "hard"; now: number }
  | { readonly type: "hold"; now: number }
  | { readonly type: "quit"; now: number }
  | { readonly type: "dispose" }

const KINDS: readonly TetrisKind[] = ["I", "O", "T", "S", "Z", "J", "L"]

// The four rotation states of each kind as [col, row] offsets inside a 4x4 box, screen y growing downward.
const SHAPES: Record<TetrisKind, readonly (readonly (readonly [number, number])[])[]> = {
  I: [
    [[0, 1], [1, 1], [2, 1], [3, 1]],
    [[2, 0], [2, 1], [2, 2], [2, 3]],
    [[0, 2], [1, 2], [2, 2], [3, 2]],
    [[1, 0], [1, 1], [1, 2], [1, 3]],
  ],
  O: [
    [[1, 0], [2, 0], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [2, 1]],
  ],
  T: [
    [[1, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [1, 1], [2, 1], [1, 2]],
    [[0, 1], [1, 1], [2, 1], [1, 2]],
    [[1, 0], [0, 1], [1, 1], [1, 2]],
  ],
  S: [
    [[1, 0], [2, 0], [0, 1], [1, 1]],
    [[1, 0], [1, 1], [2, 1], [2, 2]],
    [[1, 1], [2, 1], [0, 2], [1, 2]],
    [[0, 0], [0, 1], [1, 1], [1, 2]],
  ],
  Z: [
    [[0, 0], [1, 0], [1, 1], [2, 1]],
    [[2, 0], [1, 1], [2, 1], [1, 2]],
    [[0, 1], [1, 1], [1, 2], [2, 2]],
    [[1, 0], [0, 1], [1, 1], [0, 2]],
  ],
  J: [
    [[0, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [1, 2]],
    [[0, 1], [1, 1], [2, 1], [2, 2]],
    [[1, 0], [1, 1], [0, 2], [1, 2]],
  ],
  L: [
    [[2, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [1, 1], [1, 2], [2, 2]],
    [[0, 1], [1, 1], [2, 1], [0, 2]],
    [[0, 0], [1, 0], [1, 1], [1, 2]],
  ],
}

// SRS wall kicks keyed "from to", the published y-up offsets negated for screen y. The identity offset comes first.
const KICKS_JLSTZ: Record<string, readonly (readonly [number, number])[]> = {
  "01": [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  "10": [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  "12": [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  "21": [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  "23": [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  "32": [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  "30": [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  "03": [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
}

const KICKS_I: Record<string, readonly (readonly [number, number])[]> = {
  "01": [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  "10": [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  "12": [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  "21": [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  "23": [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  "32": [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  "30": [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  "03": [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
}

// Milliseconds per gravity cell, levels 1..15, the classic table.
const GRAVITY_MS = [800, 717, 633, 550, 467, 383, 300, 222, 160, 110, 83, 67, 50, 43, 33]

const EMPTY_BOARD: TetrisBoard = Object.freeze(
  Array.from({ length: TETRIS_ROWS }, () => Object.freeze(Array<TetrisCell>(TETRIS_COLS).fill(null))),
)

const DISPOSED: TetrisState = Object.freeze({ status: "disposed" })

export function createTetrisState(now: number, seed = (Math.random() * 0x100000000) >>> 0): TetrisState {
  return { status: "enter", startedAt: now, seed }
}

/** Returns the same object when no threshold is crossed and nothing moves, so the frame loop allocates nothing. */
export function transitionTetris(state: TetrisState, event: TetrisEvent): TetrisState {
  if (state.status === "disposed") return state

  if (event.type === "dispose") return DISPOSED

  if (event.type === "quit") {
    if (state.status === "exit") return state
    if (state.status === "enter") return exit(event.now, "quit", EMPTY_BOARD, 0)
    if (state.status === "over") return exit(event.now, "quit", state.board, state.score)
    if (state.status === "play" || state.status === "clear") return exit(event.now, "quit", state.board, state.score)
    return state
  }

  if (event.type === "frame") return onFrame(state, event.now)

  if (state.status !== "play") return state

  if (event.type === "left") return shift(state, -1)

  if (event.type === "right") return shift(state, 1)

  if (event.type === "ccw") return rotate(state, -1)

  if (event.type === "cw") return rotate(state, 1)

  if (event.type === "soft")
    return collides(state.board, state.kind, state.rot, state.x, state.y + 1)
      ? state
      : { ...state, y: state.y + 1, score: state.score + 1 }

  if (event.type === "hard") {
    const y = dropBox(state, state.y)
    return lock(event.now, state, y, (y - state.y) * 2)
  }

  if (event.type === "hold" && state.canHold) {
    if (state.hold === null) {
      const filled = refill(state.queue.slice(1), state)
      return spawn(event.now, { ...state, hold: state.kind, canHold: false, seed: filled.seed, bag: filled.bag }, state.queue[0], filled.queue)
    }
    return spawn(event.now, { ...state, hold: state.kind, canHold: false }, state.hold, state.queue)
  }

  return state
}

/** Movement and holds land in play and clear; on `over` only quitting is accepted. */
export function acceptsTetrisInput(state: TetrisState) {
  return state.status === "play" || state.status === "clear" || state.status === "over"
}

/** Only the active piece answers to the controls. */
export function movesTetrisPiece(state: TetrisState) {
  return state.status === "play"
}

export function tetrisLevel(lines: number) {
  return Math.min(15, 1 + Math.floor(lines / 10))
}

export function tetrisGravityMs(level: number) {
  return GRAVITY_MS[Math.min(14, Math.max(0, Math.floor(level) - 1))]
}

export function tetrominoCells(kind: TetrisKind, rot: number) {
  return SHAPES[kind][((Math.floor(rot) % 4) + 4) % 4]
}

/** Where the active piece lands, in the same box coordinates as the state; other phases report the current box. */
export function tetrisGhost(state: TetrisState) {
  if (state.status !== "play") return { x: 0, y: 0 }
  return { x: state.x, y: dropBox(state, state.y) }
}

type PlayBase = Extract<TetrisState, { status: "play" }>

/** Everything a fresh spawn box carries over from the phase that ended. */
type Carry = Omit<PlayBase, "status" | "kind" | "rot" | "x" | "y" | "queue" | "dropAt">

function exit(now: number, kind: TetrisExit, board: TetrisBoard, score: number): TetrisState {
  return { status: "exit", startedAt: now, kind, board, score }
}

function onFrame(state: TetrisState, now: number): TetrisState {
  if (state.status === "enter") {
    if (now < state.startedAt + TETRIS_TIMING.enter) return state
    const first = draw({ seed: state.seed, bag: [] })
    const filled = refill([], first)
    return spawn(now, { board: EMPTY_BOARD, hold: null, canHold: true, seed: filled.seed, score: 0, lines: 0, level: 1, bag: filled.bag }, first.kind, filled.queue)
  }

  if (state.status === "play") {
    if (now < state.dropAt) return state
    if (collides(state.board, state.kind, state.rot, state.x, state.y + 1)) return lock(now, state, state.y, 0)
    return { ...state, y: state.y + 1, dropAt: state.dropAt + tetrisGravityMs(state.level) / 1000 }
  }

  if (state.status === "clear") {
    if (now < state.startedAt + TETRIS_TIMING.clear) return state
    const filled = refill(state.queue.slice(1), state)
    const carry: Carry = {
      board: collapse(state.board, state.rows),
      hold: state.hold,
      canHold: true,
      seed: filled.seed,
      score: state.score,
      lines: state.lines,
      level: state.level,
      bag: filled.bag,
    }
    return spawn(now, carry, state.queue[0], filled.queue)
  }

  if (state.status === "over") return now < state.startedAt + TETRIS_TIMING.over ? state : exit(now, "over", state.board, state.score)

  if (state.status === "exit") return now < state.startedAt + TETRIS_TIMING.exit ? state : DISPOSED

  return state
}

/** Pulls `kind` into a fresh spawn box; a box that already collides ends the game. */
function spawn(now: number, carry: Carry, kind: TetrisKind, queue: readonly TetrisKind[]): TetrisState {
  if (collides(carry.board, kind, 0, 3, 0))
    return { status: "over", startedAt: now, board: carry.board, score: carry.score, lines: carry.lines, level: carry.level }
  return { ...carry, status: "play", kind, rot: 0, x: 3, y: 0, queue, dropAt: now + tetrisGravityMs(carry.level) / 1000 }
}

/** Merges the piece resting at row `y` into the board, scores and counts full rows, and hands over the next piece. */
function lock(now: number, state: PlayBase, y: number, bonus: number): TetrisState {
  const board = merge(state.board, state.kind, state.rot, state.x, y)
  const rows = board.flatMap((row, index) => (row.every((cell) => cell !== null) ? [index] : []))
  const score = state.score + bonus
  if (rows.length === 0) {
    const filled = refill(state.queue.slice(1), state)
    return spawn(now, { ...state, board, score, canHold: true, seed: filled.seed, bag: filled.bag }, state.queue[0], filled.queue)
  }

  const lines = state.lines + rows.length
  return {
    status: "clear",
    startedAt: now,
    board,
    rows,
    queue: state.queue,
    bag: state.bag,
    hold: state.hold,
    canHold: true,
    seed: state.seed,
    score: score + TETRIS_SCORES[rows.length] * state.level,
    lines,
    level: tetrisLevel(lines),
    dropAt: state.dropAt,
  }
}

/** Draws from the 7-bag until the queue again holds five kinds. */
function refill(queue: readonly TetrisKind[], state: { seed: number; bag: readonly TetrisKind[] }) {
  let filled = { queue, seed: state.seed, bag: state.bag }
  while (filled.queue.length < 5) {
    const drawn = draw(filled)
    filled = { queue: [...filled.queue, drawn.kind], seed: drawn.seed, bag: drawn.bag }
  }
  return { ...filled, queue: Object.freeze(filled.queue) }
}

/** The next kind, opening a fresh shuffled bag when the old one ran dry. */
function draw(state: { seed: number; bag: readonly TetrisKind[] }) {
  const fresh = state.bag.length > 0 ? state : shuffle(state.seed)
  return { kind: fresh.bag[0], seed: fresh.seed, bag: fresh.bag.slice(1) }
}

/** A bag of all seven kinds, shuffled by one mulberry32 run, so every seven draws are all seven kinds. */
function shuffle(seed: number) {
  const bag = [...KINDS]
  let s = seed
  for (let i = bag.length - 1; i > 0; i--) {
    s = nextSeed(s)
    const j = mulberry32(s) % (i + 1)
    const swap = bag[i]
    bag[i] = bag[j]
    bag[j] = swap
  }
  return { bag, seed: s }
}

// One mulberry32 step: the seed advances by the golden-ratio increment, the mixed value is the draw.
function nextSeed(seed: number) {
  return (seed + 0x6d2b79f5) >>> 0
}

function mulberry32(seed: number) {
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return (t ^ (t >>> 14)) >>> 0
}

function shift(state: PlayBase, dx: number): TetrisState {
  const x = state.x + dx
  if (collides(state.board, state.kind, state.rot, x, state.y)) return state
  return { ...state, x }
}

function rotate(state: PlayBase, dir: number): TetrisState {
  const rot = (((state.rot + dir) % 4) + 4) % 4
  if (state.kind === "O") return { ...state, rot }
  for (const [dx, dy] of (state.kind === "I" ? KICKS_I : KICKS_JLSTZ)[`${state.rot}${rot}`]) {
    const x = state.x + dx
    const y = state.y + dy
    if (collides(state.board, state.kind, rot, x, y)) continue
    return { ...state, rot, x, y }
  }
  return state
}

/** The piece box at (x, y) touches no wall, floor or settled cell. */
function collides(board: TetrisBoard, kind: TetrisKind, rot: number, x: number, y: number) {
  return tetrominoCells(kind, rot).some(([col, row]) => {
    const cx = x + col
    const cy = y + row
    return cx < 0 || cx >= TETRIS_COLS || cy >= TETRIS_ROWS || (cy >= 0 && board[cy][cx] !== null)
  })
}

/** The lowest free box row for the piece at its current column. */
function dropBox(state: PlayBase, y: number) {
  let bottom = y
  while (!collides(state.board, state.kind, state.rot, state.x, bottom + 1)) bottom++
  return bottom
}

function merge(board: TetrisBoard, kind: TetrisKind, rot: number, x: number, y: number): TetrisBoard {
  const rows = board.map((row) => [...row])
  for (const [col, row] of tetrominoCells(kind, rot)) {
    const cy = y + row
    if (cy >= 0) rows[cy][x + col] = kind
  }
  return Object.freeze(rows.map((row) => Object.freeze(row)))
}

function collapse(board: TetrisBoard, rows: readonly number[]): TetrisBoard {
  const kept = board.filter((_, index) => !rows.includes(index))
  const empty = Array.from({ length: rows.length }, () => Array<TetrisCell>(TETRIS_COLS).fill(null))
  return Object.freeze([...empty, ...kept].map((row) => Object.freeze([...row])))
}
