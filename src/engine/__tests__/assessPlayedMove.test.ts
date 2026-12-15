import { describe, expect, test } from 'vitest'
import { gameReducer, initialGameState } from '../../hooks/gameReducer'
import { position } from '../../test/chessTestUtils'
import { applyEngineMove, generatePositionKey } from '../../utils/chessUtils'
import type { Board, ChessPiece, Square } from '../../types/chess'
import { assessPlayedMove } from '../assessPlayedMove'
import { resetOpeningBookCache } from '../openingBook'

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
    resetOpeningBookCache()
    expect(assessPlayedMove(initialGameState, { from: 'e2', to: 'e4' })).toBe('book')
  })

  test('Nc3 after e4 e5 is Book from the shipped opening book', () => {
    resetOpeningBookCache()
    const state = play([
      ['e2', 'e4'],
      ['e7', 'e5'],
    ])
    expect(assessPlayedMove(state, { from: 'b1', to: 'c3' })).toBe('book')
  })

  test('d4 after e4 c5 Nf3 d6 is not in the shipped book', () => {
    resetOpeningBookCache()
    const state = play([
      ['e2', 'e4'],
      ['c7', 'c5'],
      ['g1', 'f3'],
      ['d7', 'd6'],
    ])
    expect(assessPlayedMove(state, { from: 'd2', to: 'd4' })).not.toBe('book')
  })

  test('a king escape in check is scored at the same extended depth as the best move', () => {
    const state = position({
      e4: { type: 'king', color: 'white', hasMoved: true },
      d5: { type: 'pawn', color: 'white', hasMoved: true },
      e8: { type: 'rook', color: 'black', hasMoved: true },
      d7: { type: 'pawn', color: 'black', hasMoved: true },
      a8: { type: 'king', color: 'black', hasMoved: true },
    })
    expect(state.gameStatus).toBe('check')
    expect(assessPlayedMove(state, { from: 'e4', to: 'f3' })).toBe('inaccuracy')
    expect(assessPlayedMove(state, { from: 'e4', to: 'f4' })).toBe('inaccuracy')
    expect(assessPlayedMove(state, { from: 'e4', to: 'f5' })).toBe('mistake')
  })

  test('a move that repeats the position for the third time is not treated as a win', () => {
    const board: Board = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => null))
    const place = (square: Square, piece: ChessPiece) => {
      const row = 8 - Number(square[1])
      const col = square.charCodeAt(0) - 97
      board[row][col] = piece
    }
    place('e1', { type: 'king', color: 'white', hasMoved: true })
    place('a1', { type: 'rook', color: 'white', hasMoved: true })
    place('e8', { type: 'king', color: 'black', hasMoved: true })
    const noRights = {
      white: { kingSide: false, queenSide: false },
      black: { kingSide: false, queenSide: false },
    }
    const repeated = applyEngineMove(board, 'a1', 'a2', noRights, null)
    expect(repeated).not.toBeNull()
    const repeatedKey = generatePositionKey(repeated!.board, 'black', noRights, null)
    const rootKey = generatePositionKey(board, 'white', noRights, null)
    const state = position({
      e1: { type: 'king', color: 'white', hasMoved: true },
      a1: { type: 'rook', color: 'white', hasMoved: true },
      e8: { type: 'king', color: 'black', hasMoved: true },
    })
    state.positionCounts = { [rootKey]: 1, [repeatedKey]: 2 }
    expect(assessPlayedMove(state, { from: 'a1', to: 'a2' }, 2)).toBe('blunder')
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
