import { describe, expect, test } from 'vitest'
import { gameReducer, initialGameState } from '../../hooks/gameReducer'
import { position } from '../../test/chessTestUtils'
import type { Square } from '../../types/chess'
import { assessPlayedMove } from '../assessPlayedMove'

const timestamp = new Date('2026-12-15T12:00:00.000Z')

function play(moves: Array<[Square, Square]>) {
  let state = initialGameState
  for (const [from, to] of moves) {
    state = gameReducer(state, { type: 'SELECT_SQUARE', square: from, timestamp })
    state = gameReducer(state, { type: 'MAKE_MOVE', from, to, timestamp })
  }
  return state
}

describe('assessPlayedMove', () => {
  test('e2-e4 from the start is Book because it continues the opening book', () => {
    expect(assessPlayedMove(initialGameState, { from: 'e2', to: 'e4' })).toBe('book')
  })

  test('scholar mate Qxf7 is Brilliant because the move checkmates', () => {
    const beforeMate = play([
      ['e2', 'e4'],
      ['e7', 'e5'],
      ['d1', 'h5'],
      ['b8', 'c6'],
      ['f1', 'c4'],
      ['g8', 'f6'],
    ])
    const mated = play([
      ['e2', 'e4'],
      ['e7', 'e5'],
      ['d1', 'h5'],
      ['b8', 'c6'],
      ['f1', 'c4'],
      ['g8', 'f6'],
      ['h5', 'f7'],
    ])
    expect(mated.gameStatus).toBe('checkmate')
    expect(mated.moveHistory.at(-1)?.notation).toBe('Qxf7#')
    expect(assessPlayedMove(beforeMate, { from: 'h5', to: 'f7' })).toBe('brilliant')
  })

  test('hanging the queen where the knight takes it is a Blunder', () => {
    const state = position({
      e1: { type: 'king', color: 'white', hasMoved: true },
      d1: { type: 'queen', color: 'white', hasMoved: true },
      e8: { type: 'king', color: 'black', hasMoved: true },
      f6: { type: 'knight', color: 'black', hasMoved: true },
    })
    expect(assessPlayedMove(state, { from: 'd1', to: 'h5' })).toBe('blunder')
  })
})
