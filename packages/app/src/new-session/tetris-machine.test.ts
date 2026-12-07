import { describe, expect, test } from "bun:test"
import {
  TETRIS_COLS,
  TETRIS_ROWS,
  TETRIS_TIMING,
  acceptsTetrisInput,
  createTetrisState,
  movesTetrisPiece,
  tetrisGhost,
  tetrisGravityMs,
  tetrisLevel,
  tetrominoCells,
  transitionTetris,
  type TetrisBoard,
  type TetrisCell,
  type TetrisEvent,
  type TetrisState,
} from "./tetris-machine"

type Play = Extract<TetrisState, { status: "play" }>

const frame = (now: number): TetrisEvent => ({ type: "frame", now })

const run = (events: TetrisEvent[], state: TetrisState = createTetrisState(0, 7)) => events.reduce(transitionTetris, state)

// Spawning at 0.6, so play runs from there.
const playing = (seed = 7) => play(run([frame(0.6)], createTetrisState(0, seed)))

const play = (state: TetrisState): Play => {
  if (state.status !== "play") throw new Error(`expected play, got ${state.status}`)
  return state
}

// A real spawned state with fields overridden, so tests steer a known piece.
const playState = (over: Partial<Play> = {}): Play => ({ ...play(playing()), ...over })

const row = (cell: (col: number) => TetrisCell): readonly TetrisCell[] => Array.from({ length: TETRIS_COLS }, (_, col) => cell(col))

const bottomRowBoard = (gap: number): TetrisBoard =>
  Object.freeze(
    Array.from({ length: TETRIS_ROWS }, (_, r) => Object.freeze(row((col) => (r === TETRIS_ROWS - 1 && col !== gap ? "O" : null)))),
  )

const topCellBoard = (col: number): TetrisBoard =>
  Object.freeze(Array.from({ length: TETRIS_ROWS }, (_, r) => Object.freeze(row((c) => (r === 0 && c === col ? "I" : null)))))

describe("tetris machine", () => {
  test("the enter phase spawns the first piece with a five-kind queue", () => {
    const entering = createTetrisState(0, 42)
    expect(transitionTetris(entering, frame(0.599))).toBe(entering)

    const state = play(transitionTetris(entering, frame(TETRIS_TIMING.enter)))
    expect(state.x).toBe(3)
    expect(state.y).toBe(0)
    expect(state.rot).toBe(0)
    expect(state.queue).toHaveLength(5)
    expect(state.dropAt).toBeCloseTo(1.4, 10)
    expect(state.score).toBe(0)
    expect(state.lines).toBe(0)
    expect(state.level).toBe(1)
    expect(state.hold).toBeNull()
    expect(state.canHold).toBe(true)
    expect(state.board).toHaveLength(TETRIS_ROWS)
    expect(state.board.every((r) => r.length === TETRIS_COLS && r.every((cell) => cell === null))).toBe(true)

    // The same seed spawns the same game.
    expect(play(transitionTetris(createTetrisState(0, 42), frame(0.6))).queue).toEqual(state.queue)
  })

  test("the piece slides until it rests against a wall", () => {
    let state = playState({ kind: "O", x: 3 })
    for (let i = 0; i < 4; i++) state = play(transitionTetris(state, { type: "left", now: 1 }))
    expect(state.x).toBe(-1)
    expect(transitionTetris(state, { type: "left", now: 1 })).toBe(state)

    state = playState({ kind: "O", x: 3 })
    for (let i = 0; i < 4; i++) state = play(transitionTetris(state, { type: "right", now: 1 }))
    expect(state.x).toBe(7)
    expect(transitionTetris(state, { type: "right", now: 1 })).toBe(state)
  })

  test("an I piece flat against the left wall rotates with a wall kick", () => {
    const vertical = playState({ kind: "I", rot: 1, x: -2, y: 5 })
    const kicked = play(transitionTetris(vertical, { type: "cw", now: 1 }))
    expect(kicked).not.toBe(vertical)
    expect(kicked.rot).toBe(2)
    expect(kicked.x).toBe(0)
    expect(kicked.y).toBe(5)
  })

  test("gravity steps at dropAt and locks when blocked below", () => {
    const state = playing()
    expect(transitionTetris(state, frame(state.dropAt - 0.001))).toBe(state)

    const stepped = play(transitionTetris(state, frame(state.dropAt)))
    expect(stepped.y).toBe(1)
    expect(stepped.dropAt).toBeCloseTo(state.dropAt + tetrisGravityMs(1) / 1000, 10)

    const resting = playState({ kind: "O", y: 18, dropAt: 3 })
    const locked = play(transitionTetris(resting, frame(3)))
    expect(locked.y).toBe(0)
    expect(locked.board[18][4]).toBe("O")
    expect(locked.board[19][5]).toBe("O")
  })

  test("a full row clears, scores 40 at level 1, and collapses after the clear phase", () => {
    const resting = playState({ kind: "I", rot: 1, x: 1, y: 16, board: bottomRowBoard(3), dropAt: 2 })
    const cleared = transitionTetris(resting, frame(2))
    if (cleared.status !== "clear") throw new Error(`expected clear, got ${cleared.status}`)
    expect(cleared.rows).toEqual([19])
    expect(cleared.score).toBe(40)
    expect(cleared.lines).toBe(1)
    expect(cleared.level).toBe(1)
    expect(transitionTetris(cleared, frame(cleared.startedAt + TETRIS_TIMING.clear - 0.01))).toBe(cleared)

    const next = play(transitionTetris(cleared, frame(cleared.startedAt + TETRIS_TIMING.clear)))
    expect(next.board[19][3]).toBe("I")
    expect(next.board[19][4]).toBeNull()
    expect(next.board[17][3]).toBe("I")
    expect(next.board[16][3]).toBeNull()
    expect(next.board[0].every((cell) => cell === null)).toBe(true)
    expect(next.y).toBe(0)
  })

  test("clears score with the level", () => {
    const resting = playState({ kind: "I", rot: 1, x: 1, y: 16, board: bottomRowBoard(3), dropAt: 2, level: 3, lines: 20 })
    const cleared = transitionTetris(resting, frame(2))
    if (cleared.status !== "clear") throw new Error(`expected clear, got ${cleared.status}`)
    expect(cleared.score).toBe(120)
    expect(cleared.lines).toBe(21)
    expect(cleared.level).toBe(3)
  })

  test("soft drop scores one per row, hard drop two, and both stop where the piece rests", () => {
    const state = playing()
    const soft = play(transitionTetris(state, { type: "soft", now: 1 }))
    expect(soft.y).toBe(1)
    expect(soft.score).toBe(1)
    expect(soft.dropAt).toBe(state.dropAt)

    const resting = playState({ kind: "O", y: 18 })
    expect(transitionTetris(resting, { type: "soft", now: 1 })).toBe(resting)

    const falling = playState({ kind: "O", x: 3, y: 0 })
    const dropped = play(transitionTetris(falling, { type: "hard", now: 5 }))
    expect(dropped.score).toBe(36)
    expect(dropped.board[18][4]).toBe("O")
    expect(dropped.board[19][5]).toBe("O")
    expect(dropped.y).toBe(0)
  })

  test("hold swaps the piece once per lock", () => {
    const fresh = playState({ kind: "I", hold: null, canHold: true })
    const held = play(transitionTetris(fresh, { type: "hold", now: 1 }))
    expect(held.kind).toBe(fresh.queue[0])
    expect(held.hold).toBe("I")
    expect(held.canHold).toBe(false)
    expect(held.queue).toHaveLength(5)
    expect(held.x).toBe(3)
    expect(held.y).toBe(0)
    expect(transitionTetris(held, { type: "hold", now: 1 })).toBe(held)

    const swapped = play(transitionTetris(playState({ kind: "I", hold: "T", canHold: true }), { type: "hold", now: 1 }))
    expect(swapped.kind).toBe("T")
    expect(swapped.hold).toBe("I")

    const resting = playState({ kind: "O", y: 18, dropAt: 3, canHold: false })
    expect(play(transitionTetris(resting, frame(3))).canHold).toBe(true)
  })

  test("the first seven drawn kinds are one full 7-bag", () => {
    const first = play(playing(11))
    const second = play(transitionTetris(first, { type: "hard", now: 5 }))
    const drawn = [first.kind, ...first.queue, second.queue[4]]
    expect(new Set(drawn).size).toBe(7)
  })

  test("a spawn box that already collides ends the game, which then exits", () => {
    const resting = playState({ kind: "O", y: 18, dropAt: 3, board: topCellBoard(4), queue: ["T", "T", "T", "T", "T"] })
    const over = transitionTetris(resting, frame(3))
    if (over.status !== "over") throw new Error(`expected over, got ${over.status}`)
    expect(over.startedAt).toBe(3)
    expect(over.board[0][4]).toBe("I")
    expect(transitionTetris(over, frame(over.startedAt + TETRIS_TIMING.over - 0.01))).toBe(over)

    const exiting = transitionTetris(over, frame(over.startedAt + TETRIS_TIMING.over))
    if (exiting.status !== "exit") throw new Error(`expected exit, got ${exiting.status}`)
    expect(exiting.kind).toBe("over")
    expect(transitionTetris(exiting, frame(exiting.startedAt + TETRIS_TIMING.exit))).toEqual({ status: "disposed" })
  })

  test("quitting carries the board and score, once", () => {
    const fromEnter = transitionTetris(createTetrisState(0, 1), { type: "quit", now: 1 })
    if (fromEnter.status !== "exit") throw new Error("expected exit")
    expect(fromEnter.kind).toBe("quit")
    expect(fromEnter.score).toBe(0)
    expect(fromEnter.board).toHaveLength(TETRIS_ROWS)

    const state = playState({ score: 50 })
    const quit = transitionTetris(state, { type: "quit", now: 4 })
    if (quit.status !== "exit") throw new Error("expected exit")
    expect(quit.kind).toBe("quit")
    expect(quit.score).toBe(50)
    expect(quit.board).toBe(state.board)
    expect(transitionTetris(quit, { type: "quit", now: 5 })).toBe(quit)
  })

  test("unmounting ends the game from any phase and ignores everything after", () => {
    const disposed = transitionTetris(playing(), { type: "dispose" })
    expect(disposed).toEqual({ status: "disposed" })
    expect(transitionTetris(createTetrisState(0, 1), { type: "dispose" })).toBe(disposed)

    for (const event of [frame(50), { type: "left", now: 50 }, { type: "quit", now: 50 }] satisfies TetrisEvent[])
      expect(transitionTetris(disposed, event)).toBe(disposed)
  })

  test("events that do not apply keep the identical state", () => {
    const state = playing()
    const entering = createTetrisState(0, 1)
    const over: TetrisState = { status: "over", startedAt: 10, board: state.board, score: 0, lines: 0, level: 1 }
    const held = playState({ canHold: false })
    expect(transitionTetris(held, { type: "hold", now: 1 })).toBe(held)
    expect(transitionTetris(over, { type: "left", now: 11 })).toBe(over)
    expect(transitionTetris(entering, { type: "cw", now: 1 })).toBe(entering)
  })

  test("the ghost reports the landing box on the stack top", () => {
    expect(tetrisGhost(playState({ kind: "T", x: 3, y: 0 }))).toEqual({ x: 3, y: 18 })
    expect(tetrisGhost(playState({ kind: "T", x: 3, y: 0, board: bottomRowBoard(9) }))).toEqual({ x: 3, y: 17 })
    expect(tetrisGhost(createTetrisState(0, 1))).toEqual({ x: 0, y: 0 })
  })

  test("levels and gravity follow the classic table", () => {
    expect(tetrisLevel(0)).toBe(1)
    expect(tetrisLevel(9)).toBe(1)
    expect(tetrisLevel(10)).toBe(2)
    expect(tetrisLevel(140)).toBe(15)
    expect(tetrisLevel(999)).toBe(15)
    expect(tetrisGravityMs(1)).toBe(800)
    expect(tetrisGravityMs(2)).toBe(717)
    expect(tetrisGravityMs(15)).toBe(33)
    expect(tetrisGravityMs(16)).toBe(33)
  })

  test("the shapes are standard SRS with normalized rotations", () => {
    expect(tetrominoCells("I", 0)).toEqual([[0, 1], [1, 1], [2, 1], [3, 1]])
    expect(tetrominoCells("O", 0)).toEqual(tetrominoCells("O", 2))
    expect(tetrominoCells("T", 5)).toEqual(tetrominoCells("T", 1))
    expect(tetrominoCells("T", -1)).toEqual(tetrominoCells("T", 3))
  })

  test("input is accepted in play, clear and over; only play moves the piece", () => {
    const state = playing()
    const clear: TetrisState = {
      status: "clear",
      startedAt: 1,
      board: state.board,
      rows: [],
      queue: state.queue,
      bag: state.bag,
      hold: null,
      canHold: true,
      seed: state.seed,
      score: 0,
      lines: 0,
      level: 1,
      dropAt: 2,
    }
    const over: TetrisState = { status: "over", startedAt: 1, board: state.board, score: 0, lines: 0, level: 1 }

    expect(acceptsTetrisInput(createTetrisState(0, 1))).toBe(false)
    expect(acceptsTetrisInput(state)).toBe(true)
    expect(acceptsTetrisInput(clear)).toBe(true)
    expect(acceptsTetrisInput(over)).toBe(true)
    expect(acceptsTetrisInput({ status: "disposed" })).toBe(false)
    expect(movesTetrisPiece(state)).toBe(true)
    expect(movesTetrisPiece(clear)).toBe(false)
    expect(movesTetrisPiece(over)).toBe(false)
  })
})
