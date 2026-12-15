import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import shippedBook from '../../../public/opening-book.json'
import { computeBestMoveProgress, resetTranspositionTable } from '../ai'
import { getBookMove, resetOpeningBookCache } from '../openingBook'
import { gameReducer, initialGameState } from '../../hooks/gameReducer'
import { createEmptyBoard, setPiece } from '../../test/chessTestUtils'
import { getValidMoves } from '../../utils/moveValidation'
import type { GameState, Square } from '../../types/chess'

function playFromStart(moves: Array<[Square, Square]>, style: 'balanced' | 'aggressive' | 'positional' = 'balanced'): GameState {
  let state: GameState = initialGameState
  const timestamp = new Date('2026-12-13T12:00:00.000Z')
  for (const [from, to] of moves) {
    state = gameReducer(state, { type: 'SELECT_SQUARE', square: from, timestamp })
    state = gameReducer(state, { type: 'MAKE_MOVE', from, to, timestamp })
  }
  return {
    ...state,
    mode: 'pvai',
    aiSettings: { aiPlays: state.currentPlayer, depth: 3, moveTimeMs: 1200, autoAnalyze: false, style },
  }
}

describe('openingBook', () => {
  beforeEach(() => {
    resetOpeningBookCache()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('falls back to the built-in e5 reply after e4 when the opening book is offline', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'))
    const s = playFromStart([['e2', 'e4']], 'balanced')
    const m = await getBookMove(s)
    expect(m).toEqual({ from: 'e7', to: 'e5' })
  })

  test('search finds a legal reply to a3 when the book is offline and no built-in line matches', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'))
    resetTranspositionTable()
    const state = playFromStart([['a2', 'a3']])
    const progress = []
    for await (const event of computeBestMoveProgress(state, 1, 1200, { now: () => 0 })) {
      progress.push(event)
    }
    const result = progress.at(-1)
    expect(result?.source).toBe('search')
    const move = result?.bestMove
    if (!move) throw new Error('Expected a reply to 1. a3')
    expect(getValidMoves(state.board, move.from, 'black', state.castlingRights, state.enPassantTarget))
      .toContain(move.to)
  })

  test('a legal book move is ignored when the position differs from the opening', async () => {
    const state = playFromStart([])
    const board = createEmptyBoard()
    setPiece(board, 'a1', { type: 'king', color: 'white', hasMoved: true })
    setPiece(board, 'a8', { type: 'king', color: 'black', hasMoved: true })
    setPiece(board, 'e2', { type: 'pawn', color: 'white', hasMoved: false })
    setPiece(board, 'e7', { type: 'pawn', color: 'black', hasMoved: false })
    const custom = { ...state, board }
    await expect(getBookMove(custom)).resolves.toBeNull()

    const timestamp = new Date(0)
    const selected = gameReducer({ ...custom, mode: 'pvp' }, { type: 'SELECT_SQUARE', square: 'e2', timestamp })
    const afterE4 = gameReducer(selected, { type: 'MAKE_MOVE', from: 'e2', to: 'e4', timestamp })
    expect(afterE4.moveHistory).toHaveLength(1)
    await expect(getBookMove({ ...afterE4, mode: 'pvai', aiSettings: { aiPlays: 'black' } })).resolves.toBeNull()
  })

  test('book suggests Nc6 after Nf3 in e4 e5', async () => {
    const s = playFromStart([['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3']], 'balanced')
    const m = await getBookMove(s)
    expect(m).toEqual({ from: 'b8', to: 'c6' })
  })

  test('book skips candidates whose source piece is missing on the current board', async () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
    setPiece(board, 'e4', { type: 'pawn', color: 'white', hasMoved: true })

    const s: GameState = {
      ...playFromStart([['e2', 'e4']], 'balanced'),
      board,
    }

    await expect(getBookMove(s)).resolves.toBeNull()
  })

  test('book rejects illegal candidates when candidate square is blocked or pinned', async () => {
    const afterE4 = playFromStart([['e2', 'e4']], 'balanced')
    // Mock book with an illegal Black move e7->e4 (pawn cannot jump/capture straight ahead)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      json: async () => ({
        lines: [{ moves: ['e2e4', 'e7e4'], side: 'black', style: 'balanced' }],
      }),
    } as Response)

    await expect(getBookMove(afterE4)).resolves.toBeNull()
  })

  test('all 12 shipped lines in public/opening-book.json replay legally and return legal book moves', async () => {
    expect(shippedBook.lines).toHaveLength(12)

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      json: async () => shippedBook,
    } as Response)

    for (const line of shippedBook.lines) {
      if (line.side !== 'white' && line.side !== 'black') throw new Error('Invalid opening side')
      const style = line.style ?? 'balanced'
      if (style !== 'balanced' && style !== 'aggressive' && style !== 'positional') {
        throw new Error('Invalid opening style')
      }
      let state: GameState = initialGameState
      for (let i = 0; i < line.moves.length; i++) {
        const moveStr = line.moves[i]
        const from = moveStr.slice(0, 2) as Square
        const to = moveStr.slice(2, 4) as Square
        const legalTargets = getValidMoves(
          state.board,
          from,
          state.currentPlayer,
          state.castlingRights,
          state.enPassantTarget
        )
        expect(legalTargets).toContain(to)

        // When it's Black's turn (matching line.side), getBookMove must return a legal move
        if (state.currentPlayer === line.side) {
          const queryState: GameState = {
            ...state,
            mode: 'pvai',
            aiSettings: {
              aiPlays: line.side,
              depth: 2,
              moveTimeMs: 1200,
              autoAnalyze: false,
              style,
            },
          }
          const bookMove = await getBookMove(queryState)
          expect(bookMove).not.toBeNull()
          const bookTargets = getValidMoves(
            queryState.board,
            bookMove!.from,
            queryState.currentPlayer,
            queryState.castlingRights,
            queryState.enPassantTarget
          )
          expect(bookTargets).toContain(bookMove!.to)
        }

        const timestamp = new Date('2026-12-13T12:00:00.000Z')
        state = gameReducer(state, { type: 'SELECT_SQUARE', square: from, timestamp })
        state = gameReducer(state, { type: 'MAKE_MOVE', from, to, timestamp })
      }
    }
  })
})
