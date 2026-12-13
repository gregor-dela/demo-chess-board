import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { gameReducer, initialGameState } from '../gameReducer'
import { useChessGame } from '../useChessGame'
import { applyMoveToState, createMoveFromState, isLegalMoveForTurn } from '../moveStateHelpers'
import { BOARD_SIZE, getSquareFromCoordinates } from '../../utils/board'
import { getValidMoves } from '../../utils/moveValidation'
import type { AiProgress, GameState, PieceColor, PromotionPiece, Square } from '../../types/chess'

const clientMocks = vi.hoisted(() => ({
  computeBestMoveProgressAsync: vi.fn(),
  resetAIClient: vi.fn(),
}))

vi.mock('../../engine/aiClient', () => ({
  computeBestMoveProgressAsync: clientMocks.computeBestMoveProgressAsync,
  resetAIClient: clientMocks.resetAIClient,
}))

function enumerateLegalMoves(state: GameState): Array<{ from: Square; to: Square; isPromo: boolean }> {
  const moves: Array<{ from: Square; to: Square; isPromo: boolean }> = []
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const piece = state.board[r][c]
      if (!piece || piece.color !== state.currentPlayer) continue
      const from = getSquareFromCoordinates(r, c)
      const targets = getValidMoves(state.board, from, piece.color, state.castlingRights, state.enPassantTarget)
      for (const to of targets) {
        const isPromo =
          piece.type === 'pawn' &&
          ((piece.color === 'white' && to[1] === '8') || (piece.color === 'black' && to[1] === '1'))
        moves.push({ from, to, isPromo })
      }
    }
  }
  return moves
}

function replayHistoryFromStart(start: GameState, history: GameState['moveHistory']): GameState {
  let replayed = start
  let expectedMover: PieceColor = start.currentPlayer
  for (let i = 0; i < history.length; i++) {
    const recorded = history[i]
    expect(recorded.piece.color).toBe(expectedMover)
    expect(
      isLegalMoveForTurn(replayed, {
        from: recorded.from,
        to: recorded.to,
        promotion: recorded.promotion as PromotionPiece | undefined,
      })
    ).toBe(true)
    const built = createMoveFromState(replayed, recorded.from, recorded.to, recorded.promotion)
    expect(built).not.toBeNull()
    replayed = applyMoveToState(replayed, { ...built!, timestamp: recorded.timestamp })
    expectedMover = expectedMover === 'white' ? 'black' : 'white'
  }
  return replayed
}

describe('gameReducer invariants — seeded mixed-action regression', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clientMocks.computeBestMoveProgressAsync.mockReset()
    clientMocks.resetAIClient.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('seed-42 mixed action stream preserves legal alternating history, board/count parity, and clean navigation', () => {
    const seed = 42
    let s = seed >>> 0
    const nextRand = (): number => {
      s = (1664525 * s + 1013904223) >>> 0
      return s
    }
    const pickIndex = (count: number): number => Math.floor((nextRand() * count) / 2 ** 32)

    let state: GameState = initialGameState
    const promotions: PromotionPiece[] = ['queen', 'rook', 'bishop', 'knight']

    for (let step = 0; step < 120; step++) {
      try {
        const roll = pickIndex(10)

        if (state.pendingPromotion) {
          if (roll < 3) {
            state = gameReducer(state, { type: 'UNDO_MOVE' })
            expect(state.pendingPromotion).toBeNull()
          } else if (roll < 5) {
            state = gameReducer(state, { type: 'CANCEL_PROMOTION' })
            expect(state.pendingPromotion).toBeNull()
          } else {
            const promo = promotions[pickIndex(promotions.length)]
            state = gameReducer(state, {
              type: 'COMPLETE_PROMOTION',
              piece: promo,
              timestamp: new Date(1700000000000 + step * 1000),
            })
          }
        } else if (roll === 0) {
          state = gameReducer(state, { type: 'TOGGLE_MODE' })
        } else if (roll === 1 && state.mode === 'pvai') {
          const aiPlays: PieceColor = pickIndex(2) === 0 ? 'white' : 'black'
          state = gameReducer(state, { type: 'SET_AI_SETTINGS', settings: { aiPlays } })
        } else if (roll === 2 && state.moveHistory.length > 0) {
          state = gameReducer(state, { type: 'UNDO_MOVE' })
          expect(state.pendingPromotion).toBeNull()
        } else if (roll === 3 && state.redoHistory.length > 0) {
          state = gameReducer(state, { type: 'REDO_MOVE' })
          expect(state.pendingPromotion).toBeNull()
        } else if (roll === 4) {
          // Intentionally mismatched drop / forged move
          const ts = new Date(1700000000000 + step * 1000)
          const sel = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e2', timestamp: ts })
          state = gameReducer(sel, { type: 'MAKE_MOVE', from: 'a1', to: 'e4', timestamp: ts })
        } else {
          const legal = enumerateLegalMoves(state)
          if (legal.length === 0) {
            // Undo back into playable position if terminal
            state = gameReducer(state, { type: 'UNDO_MOVE' })
          } else {
            const chosen = legal[pickIndex(legal.length)]
            const isAiTurn =
              state.mode === 'pvai' && state.currentPlayer === (state.aiSettings?.aiPlays ?? 'black')
            const ts = new Date(1700000000000 + step * 1000)
            if (isAiTurn) {
              state = gameReducer(state, {
                type: 'AI_MOVE',
                revision: state.aiRevision,
                move: {
                  from: chosen.from,
                  to: chosen.to,
                  promotion: chosen.isPromo ? 'queen' : undefined,
                },
                timestamp: ts,
              })
            } else {
              const sel = gameReducer(state, { type: 'SELECT_SQUARE', square: chosen.from, timestamp: ts })
              state = gameReducer(sel, { type: 'MAKE_MOVE', from: chosen.from, to: chosen.to, timestamp: ts })
            }
          }
        }

        // Verify full history replay invariants after every step
        const replayed = replayHistoryFromStart(initialGameState, state.moveHistory)
        expect(replayed.board).toEqual(state.board)
        expect(replayed.currentPlayer).toBe(state.currentPlayer)
        expect(replayed.positionCounts).toEqual(state.positionCounts)
        expect(replayed.halfMoveClock).toBe(state.halfMoveClock)
        expect(replayed.castlingRights).toEqual(state.castlingRights)
        expect(replayed.enPassantTarget).toBe(state.enPassantTarget)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        throw new Error(`Seed ${seed} failed at action index ${step}: ${message}`)
      }
    }
  })

  it('useChessGame PvAI undo then redo restores original AI reply without invoking worker stub offering c5', async () => {
    const c5Progress: AiProgress = {
      source: 'search',
      depth: 1,
      maxDepth: 2,
      scoreCp: 0,
      pv: [{ from: 'c7', to: 'c5' }],
      elapsedMs: 10,
      timeBudgetMs: 1000,
      bestMove: { from: 'c7', to: 'c5' },
    }
    const e5Progress: AiProgress = {
      ...c5Progress,
      pv: [{ from: 'e7', to: 'e5' }],
      bestMove: { from: 'e7', to: 'e5' },
    }
    let callCount = 0
    clientMocks.computeBestMoveProgressAsync.mockImplementation(async function* () {
      callCount += 1
      yield callCount === 1 ? e5Progress : c5Progress
    })

    const init: GameState = {
      ...initialGameState,
      mode: 'pvai',
      aiSettings: { aiPlays: 'black', depth: 2, moveTimeMs: 1000, style: 'balanced' },
    }
    const { result, unmount } = renderHook(() => useChessGame(init))

    // Human plays e4
    act(() => {
      result.current.handleSquareClick('e2')
      result.current.handlePieceDrop('e2', 'e4')
    })

    // AI replies e5
    await act(async () => {
      await vi.runAllTimersAsync()
    })
    await act(async () => {
      await vi.runAllTimersAsync()
    })

    expect(result.current.gameState.moveHistory.map((m) => m.notation)).toEqual(['e4', 'e5'])
    expect(clientMocks.computeBestMoveProgressAsync).toHaveBeenCalledTimes(1)
    const beforeUndo = result.current.gameState.moveHistory

    // Undo pair, then Redo pair -> restores exact original [e4, e5] without invoking AI stub for c5
    act(() => result.current.undoMove())
    expect(result.current.gameState.moveHistory).toEqual([])

    act(() => result.current.redoMove())
    await act(async () => {
      await vi.runAllTimersAsync()
    })

    expect(result.current.gameState.moveHistory).toEqual(beforeUndo)
    expect(clientMocks.computeBestMoveProgressAsync).toHaveBeenCalledTimes(1)
    unmount()
  })
})
