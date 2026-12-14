import { describe, expect, it } from 'vitest'
import { gameReducer, initialGameState } from '../gameReducer'
import { position } from '../../test/chessTestUtils'
import type { GameState } from '../../types/chess'

const at = (ms: number) => new Date(ms)

const play = (state: GameState, from: string, to: string, ms: number) => {
  const selected = gameReducer(state, { type: 'SELECT_SQUARE', square: from as 'e2', timestamp: at(ms) })
  return gameReducer(selected, { type: 'MAKE_MOVE', from: from as 'e2', to: to as 'e4', timestamp: at(ms) })
}

describe('gameReducer clock', () => {
  it('keeps an untimed game until a preset is chosen', () => {
    expect(initialGameState.clock).toBeNull()
  })

  it('adds the increment after a move and starts the opponent from the same instant', () => {
    const started = gameReducer(initialGameState, {
      type: 'SET_CLOCK',
      initialMs: 300_000,
      incrementMs: 3_000,
      timestamp: at(0),
    })
    const moved = play(started, 'e2', 'e4', 10_000)
    expect(moved.currentPlayer).toBe('black')
    expect(moved.clock?.whiteMs).toBe(293_000)
    expect(moved.clock?.deadline).toBe(10_000 + 300_000)
    expect(moved.gameStatus).toBe('active')
  })

  it('rejects the move when the deadline has been reached and does not award the increment', () => {
    const started = gameReducer(initialGameState, {
      type: 'SET_CLOCK',
      initialMs: 60_000,
      incrementMs: 3_000,
      timestamp: at(0),
    })
    const flagged = play(started, 'e2', 'e4', 60_000)
    expect(flagged.moveHistory).toHaveLength(0)
    expect(flagged.board).toEqual(started.board)
    expect(flagged.gameStatus).toBe('timeout')
    expect(flagged.flaggedPlayer).toBe('white')
    expect(flagged.clock?.whiteMs).toBe(0)
    expect(flagged.clock?.incrementMs).toBe(3_000)
  })

  it('flags a promotion that is chosen after the deadline without promoting', () => {
    const base = position({
      e7: { type: 'pawn', color: 'white', hasMoved: true },
      e1: { type: 'king', color: 'white', hasMoved: true },
      g8: { type: 'king', color: 'black', hasMoved: true },
    })
    const started = gameReducer(base, {
      type: 'SET_CLOCK',
      initialMs: 5_000,
      incrementMs: 1_000,
      timestamp: at(0),
    })
    const pending = play(started, 'e7', 'e8', 1_000)
    expect(pending.pendingPromotion).not.toBeNull()
    expect(getPieceSafe(pending, 'e7')?.type).toBe('pawn')
    const late = gameReducer(pending, { type: 'COMPLETE_PROMOTION', piece: 'queen', timestamp: at(5_000) })
    expect(late.gameStatus).toBe('timeout')
    expect(late.pendingPromotion).toBeNull()
    expect(getPieceSafe(late, 'e7')?.type).toBe('pawn')
    expect(getPieceSafe(late, 'e8')).toBeNull()
    expect(late.clock?.whiteMs).toBe(0)
  })

  it('ignores a stale AI reply without moving the clock', () => {
    const started = gameReducer(initialGameState, {
      type: 'SET_CLOCK',
      initialMs: 60_000,
      incrementMs: 0,
      timestamp: at(0),
    })
    const moved = play(started, 'e2', 'e4', 1_000)
    const stale = gameReducer(moved, {
      type: 'AI_MOVE',
      revision: moved.aiRevision - 1,
      move: { from: 'e7', to: 'e5' },
      timestamp: at(50_000),
    })
    expect(stale.clock).toEqual(moved.clock)
    expect(stale.moveHistory).toHaveLength(1)
  })

  it('applies the increment to the AI move and the premove at the same timestamp', () => {
    const board = position({
      e2: { type: 'pawn', color: 'white', hasMoved: false },
      e7: { type: 'pawn', color: 'black', hasMoved: false },
      e1: { type: 'king', color: 'white', hasMoved: false },
      e8: { type: 'king', color: 'black', hasMoved: false },
    }, 'black')
    const armed = gameReducer({
      ...board,
      mode: 'pvai',
      aiSettings: { aiPlays: 'black', depth: 1, moveTimeMs: 200, style: 'balanced' },
    }, {
      type: 'SET_CLOCK',
      initialMs: 60_000,
      incrementMs: 1_000,
      timestamp: at(0),
    })
    const selected = gameReducer(armed, { type: 'SELECT_SQUARE', square: 'e2', timestamp: at(0) })
    const withPremove = gameReducer(selected, { type: 'MAKE_MOVE', from: 'e2', to: 'e4', timestamp: at(0) })
    const played = gameReducer(withPremove, {
      type: 'AI_MOVE',
      revision: withPremove.aiRevision,
      move: { from: 'e7', to: 'e5' },
      timestamp: at(2_000),
    })
    expect(played.premoveNotice).toBe('played')
    expect(played.currentPlayer).toBe('black')
    expect(played.clock?.blackMs).toBe(59_000)
    expect(played.clock?.whiteMs).toBe(61_000)
    expect(played.clock?.deadline).toBe(2_000 + 59_000)
  })

  it('restores the remaining time and rebases the deadline on undo and redo', () => {
    const started = gameReducer(initialGameState, {
      type: 'SET_CLOCK',
      initialMs: 60_000,
      incrementMs: 0,
      timestamp: at(0),
    })
    const moved = play(started, 'e2', 'e4', 10_000)
    const undone = gameReducer(moved, { type: 'UNDO_MOVE', timestamp: at(80_000) })
    expect(undone.currentPlayer).toBe('white')
    expect(undone.clock?.whiteMs).toBe(60_000)
    expect(undone.clock?.deadline).toBe(80_000 + 60_000)
    const redone = gameReducer(undone, { type: 'REDO_MOVE', timestamp: at(90_000) })
    expect(redone.currentPlayer).toBe('black')
    expect(redone.clock?.whiteMs).toBe(50_000)
    expect(redone.clock?.deadline).toBe(90_000 + 60_000)
  })
})

function getPieceSafe(state: GameState, square: 'e7' | 'e8' | 'g8') {
  const file = square.charCodeAt(0) - 97
  const rank = Number(square[1])
  return state.board[8 - rank][file]
}
