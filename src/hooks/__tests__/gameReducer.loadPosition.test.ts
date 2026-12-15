import { describe, expect, it } from 'vitest'
import { gameReducer, initialGameState } from '../gameReducer'
import { loadPgn } from '../../utils/pgn'

describe('gameReducer REPLACE_POSITION', () => {
  it('installs the loaded moves and keeps theme, orientation, and mode', () => {
    const loaded = loadPgn('1. e4 e5 *', { now: new Date('2026-12-15T00:00:00Z') })
    if (!loaded.ok) throw new Error('fixture')

    const themed = gameReducer(initialGameState, { type: 'SET_BOARD_THEME', theme: 'ocean' })
    const flipped = gameReducer(themed, { type: 'TOGGLE_ORIENTATION' })
    const pvai = gameReducer(flipped, { type: 'TOGGLE_MODE' })
    const selected = gameReducer(pvai, { type: 'SELECT_SQUARE', square: 'e2', timestamp: new Date('2026-12-15T00:00:00Z') })
    const next = gameReducer(selected, { type: 'REPLACE_POSITION', position: loaded.position })

    expect(next.boardTheme).toBe('ocean')
    expect(next.orientation).toBe('blackBottom')
    expect(next.mode).toBe('pvai')
    expect(next.aiSettings).toEqual(pvai.aiSettings)
    expect(next.moveHistory.map((move) => move.from + move.to)).toEqual(['e2e4', 'e7e5'])
    expect(next.gameStatus).toBe(loaded.position.gameStatus)
    expect(next.selectedSquare).toBeNull()
    expect(next.validMoves).toEqual([])
    expect(next.redoHistory).toEqual([])
    expect(next.premove).toBeNull()
    expect(next.pendingPromotion).toBeNull()
    expect(next.aiThinking).toBe(false)
    expect(next.aiError).toBeNull()
    expect(next.aiRevision).toBe(selected.aiRevision + 1)
  })
})
