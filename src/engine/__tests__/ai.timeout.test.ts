import { describe, expect, it, beforeEach, vi, afterEach } from 'vitest'
import { computeBestMoveProgress, resetTranspositionTable } from '../ai'
import { search, quiescence, resetSearchGlobals, type RepetitionContext } from '../search'
import { SearchInterruptedError, type SearchLimits } from '../searchLimits'
import { gameReducer, initialGameState } from '../../hooks/gameReducer'
import * as openingBook from '../openingBook'
import { NO_CASTLING_RIGHTS, position } from '../../test/chessTestUtils'
import type { AiProgress, GameState, Square } from '../../types/chess'

function playMoves(moves: Array<[Square, Square]>): GameState {
  let state: GameState = initialGameState
  for (const [from, to] of moves) {
    state = gameReducer(state, { type: 'SELECT_SQUARE', square: from })
    state = gameReducer(state, { type: 'MAKE_MOVE', from, to })
  }
  return {
    ...state,
    mode: 'pvai',
    aiSettings: {
      aiPlays: state.currentPlayer,
      depth: 6,
      moveTimeMs: 1200,
      autoAnalyze: false,
      style: 'balanced',
    },
  }
}

describe('AI search deadline and interruption (Task 12)', () => {
  beforeEach(() => {
    resetTranspositionTable()
    resetSearchGlobals()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('interrupts depth 2 after budget expiry on 1. e4 e5 2. Nf3 Nc6 3. Bb5 without publishing partial depth', async () => {
    vi.spyOn(openingBook, 'getBookMove').mockResolvedValue(null)
    const bb5 = playMoves([
      ['e2', 'e4'],
      ['e7', 'e5'],
      ['g1', 'f3'],
      ['b8', 'c6'],
      ['f1', 'b5'],
    ])

    // Uninterrupted depth 1 reference
    const refDepth1: AiProgress[] = []
    for await (const p of computeBestMoveProgress(bb5, 1, 1200)) {
      refDepth1.push(p)
    }
    expect(refDepth1).toHaveLength(1)
    expect(refDepth1[0].timeBudgetMs).toBe(840)

    // Advance injected fake clock after depth 1 completes so depth 2 expires mid-recursion
    resetTranspositionTable()
    let depth1Done = false
    let depth2Reads = 0
    const now = () => {
      if (!depth1Done) return 1000
      depth2Reads++
      // Let depth 2 enter recursion (first 10 reads under budget), then expire
      return depth2Reads > 10 ? 1000 + 840 : 1000 + 500
    }

    const progress: AiProgress[] = []
    for await (const p of computeBestMoveProgress(bb5, 6, 1200, { now })) {
      progress.push(p)
      depth1Done = true
    }

    expect(progress).toHaveLength(1)
    expect(progress[0].depth).toBe(1)
    expect(progress[0].timeBudgetMs).toBe(840)
    expect(progress[0].bestMove).toEqual(refDepth1[0].bestMove)
    expect(progress[0].scoreCp).toBe(refDepth1[0].scoreCp)
  })

  it('interrupts inside a full-window retry and inside a quiescence capture chain while cleaning up repCtx.path', async () => {
    vi.spyOn(openingBook, 'getBookMove').mockResolvedValue(null)

    // Mate-in-1 board where aspiration window [-100, 100] fails high and triggers a full-window retry
    const mateState: GameState = {
      ...position(
        {
          f6: { type: 'king', color: 'white', hasMoved: true },
          g6: { type: 'queen', color: 'white', hasMoved: true },
          h8: { type: 'king', color: 'black', hasMoved: true },
        },
        'white'
      ),
      mode: 'pvai',
      aiSettings: { aiPlays: 'white', depth: 2, moveTimeMs: 1200, autoAnalyze: false, style: 'balanced' },
    }

    // Complete depth 1 normally, then expire during depth 2's full-window retry
    let depth1Done = false
    let readsAfterD1 = 0
    const nowRetry = () => {
      if (!depth1Done) return 100
      readsAfterD1++
      return readsAfterD1 > 3 ? 100 + 840 : 100 + 400
    }
    const progress: AiProgress[] = []
    for await (const p of computeBestMoveProgress(mateState, 2, 1200, { now: nowRetry })) {
      progress.push(p)
      depth1Done = true
    }
    expect(progress).toHaveLength(1)
    expect(progress[0].depth).toBe(1)
    expect(progress[0].bestMove).toEqual({ from: 'g6', to: 'g7' })

    // Quiescence capture chain interruption unwinds repCtx.path cleanly
    const capPos = position(
      {
        a1: { type: 'king', color: 'white', hasMoved: true },
        d1: { type: 'queen', color: 'white', hasMoved: true },
        d4: { type: 'rook', color: 'black', hasMoved: true },
        d7: { type: 'rook', color: 'black', hasMoved: true },
        h8: { type: 'king', color: 'black', hasMoved: true },
      },
      'white'
    )
    const repCtx: RepetitionContext = { history: {}, path: new Map() }
    let qTicks = 0
    const qLimits: SearchLimits = {
      deadline: 5,
      now: () => ++qTicks,
    }
    expect(() =>
      quiescence(capPos.board, 'white', NO_CASTLING_RIGHTS, null, -Infinity, Infinity, 0, 0, repCtx, qLimits)
    ).toThrow(SearchInterruptedError)
    expect(repCtx.path.size).toBe(0)

    // Direct search interruption also unwinds repCtx.path cleanly
    let sTicks = 0
    const sLimits: SearchLimits = {
      deadline: 8,
      now: () => ++sTicks,
    }
    expect(() =>
      search(capPos.board, 'white', NO_CASTLING_RIGHTS, null, 3, -Infinity, Infinity, new Map(), 0, 0, repCtx, sLimits)
    ).toThrow(SearchInterruptedError)
    expect(repCtx.path.size).toBe(0)
  })

  it('distinguishes AbortSignal cancellation from timeout and propagates unrelated errors', async () => {
    vi.spyOn(openingBook, 'getBookMove').mockResolvedValue(null)
    const bb5 = playMoves([
      ['e2', 'e4'],
      ['e7', 'e5'],
      ['g1', 'f3'],
      ['b8', 'c6'],
      ['f1', 'b5'],
    ])

    const controller = new AbortController()
    controller.abort()
    const abortedOut: AiProgress[] = []
    for await (const p of computeBestMoveProgress(bb5, 2, 1200, { signal: controller.signal })) {
      abortedOut.push(p)
    }
    expect(abortedOut).toEqual([])

    // Unrelated error thrown inside search must propagate (not be swallowed as timeout)
    const explodingLimits: SearchLimits = {
      deadline: 999999,
      now: () => {
        throw new TypeError('unexpected clock error')
      },
    }
    expect(() =>
      search(bb5.board, 'black', bb5.castlingRights, bb5.enPassantTarget, 1, -Infinity, Infinity, new Map(), 0, 0, undefined, explodingLimits)
    ).toThrow(TypeError)
  })
})
