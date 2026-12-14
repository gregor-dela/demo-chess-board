import { describe, expect, it } from 'vitest'
import { gameReducer, initialGameState } from '../gameReducer'
import { exportPgn, importPgn } from '../../utils/pgn'
import type { LoadedGame } from '../../types/chess'

const loaded = (pgn: string): LoadedGame => {
  const result = importPgn(pgn)
  if (!result.ok) throw new Error(result.error)
  return result.game
}

const at = new Date(0)

describe('gameReducer PGN load', () => {
  it('replays an imported game from the end back to the start and forward again', () => {
    let state = gameReducer(initialGameState, {
      type: 'LOAD_GAME',
      game: loaded('1. f3 e5 2. g4 Qh4#'),
    })
    expect(state.moveHistory.map((move) => move.notation)).toEqual(['f3', 'e5', 'g4', 'Qh4#'])
    expect(state.gameStatus).toBe('checkmate')

    for (let step = 0; step < 4; step++) {
      state = gameReducer(state, { type: 'UNDO_MOVE' })
    }
    expect(state.moveHistory).toHaveLength(0)
    expect(state.currentPlayer).toBe('white')
    expect(state.gameStatus).toBe('active')
    expect(state.redoHistory).toHaveLength(4)

    for (let step = 0; step < 4; step++) {
      state = gameReducer(state, { type: 'REDO_MOVE' })
    }
    expect(state.moveHistory.map((move) => move.notation)).toEqual(['f3', 'e5', 'g4', 'Qh4#'])
    expect(state.gameStatus).toBe('checkmate')
    expect(state.redoHistory).toHaveLength(0)
  })

  it('keeps the board theme, orientation, and mode when a game is loaded', () => {
    const current = {
      ...initialGameState,
      boardTheme: 'amethyst' as const,
      orientation: 'blackBottom' as const,
      mode: 'pvai' as const,
      aiRevision: 4,
    }
    const next = gameReducer(current, { type: 'LOAD_GAME', game: loaded('1. e4 e5 *') })
    expect(next.boardTheme).toBe('amethyst')
    expect(next.orientation).toBe('blackBottom')
    expect(next.mode).toBe('pvai')
    expect(next.aiSettings).toEqual(current.aiSettings)
    expect(next.aiRevision).toBe(5)
    expect(next.aiThinking).toBe(false)
    expect(next.premove).toBeNull()
    expect(next.moveHistory.map((move) => move.notation)).toEqual(['e4', 'e5'])
  })

  it('keeps the starting FEN when play continues, and reset returns to the standard game', () => {
    let state = gameReducer(initialGameState, {
      type: 'LOAD_GAME',
      game: loaded('[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 40 12"]\n\n*'),
    })
    expect(state.startFen).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 40 12')
    expect(state.halfMoveClock).toBe(40)

    state = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e2', timestamp: at })
    state = gameReducer(state, { type: 'MAKE_MOVE', from: 'e2', to: 'e4', timestamp: at })
    expect(state.startFen).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 40 12')
    expect(exportPgn(state)).toContain('12. e4')
    expect(exportPgn(state)).toContain('[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 40 12"]')

    const reset = gameReducer({ ...state, boardTheme: 'ocean' }, { type: 'RESET_GAME' })
    expect(reset.startFen).toBeNull()
    expect(reset.startFullMove).toBe(1)
    expect(reset.moveHistory).toHaveLength(0)
    expect(reset.boardTheme).toBe('ocean')
    expect(reset.pgnHeaders.event).toBe('?')
  })
})
