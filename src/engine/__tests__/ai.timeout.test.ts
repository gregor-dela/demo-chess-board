import { describe, expect, it, beforeEach, vi, afterEach } from 'vitest'
import { computeBestMoveProgress, moveTimeWithinCap, resetTranspositionTable } from '../ai'
import { search, quiescence, resetSearchGlobals, type RepetitionContext } from '../search'
import { SearchInterruptedError, type SearchLimits } from '../searchLimits'
import { gameReducer, initialGameState } from '../../hooks/gameReducer'
import * as openingBook from '../openingBook'
import { NO_CASTLING_RIGHTS, position } from '../../test/chessTestUtils'
import { getValidMoves } from '../../utils/moveValidation'
import type { AiProgress, GameState, Square } from '../../types/chess'

function playMoves(moves: Array<[Square, Square]>): GameState {
  let state: GameState = initialGameState
  const timestamp = new Date('2026-12-13T12:00:00.000Z')
  for (const [from, to] of moves) {
    state = gameReducer(state, { type: 'SELECT_SQUARE', square: from, timestamp })
    state = gameReducer(state, { type: 'MAKE_MOVE', from, to, timestamp })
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
    openingBook.resetOpeningBookCache()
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

  it('returns legal fallback move with source="fallback" and depth=0 on pre-depth-1 expiration, and no move on finished game', async () => {
    vi.spyOn(openingBook, 'getBookMove').mockResolvedValue(null)
    const bb5 = playMoves([
      ['e2', 'e4'],
      ['e7', 'e5'],
      ['g1', 'f3'],
      ['b8', 'c6'],
      ['f1', 'b5'],
    ])

    // Clock immediately expires before depth 1 completes
    let calls = 0
    const now = () => {
      calls++
      return calls === 1 ? 1000 : 1000 + 1000
    }
    const progress: AiProgress[] = []
    for await (const p of computeBestMoveProgress(bb5, 4, 1200, { now })) {
      progress.push(p)
    }

    expect(progress).toHaveLength(1)
    const last = progress[progress.length - 1]
    expect(last.source).toBe('fallback')
    expect(last.depth).toBe(0)
    expect(last.bestMove).not.toBeNull()
    const legalTargets = getValidMoves(
      bb5.board,
      last.bestMove!.from,
      bb5.currentPlayer,
      bb5.castlingRights,
      bb5.enPassantTarget
    )
    expect(legalTargets).toContain(last.bestMove!.to)

    // Finished game yields no move
    const finishedState: GameState = { ...bb5, gameStatus: 'checkmate' }
    const finishedProgress: AiProgress[] = []
    for await (const p of computeBestMoveProgress(finishedState, 2, 1200)) {
      finishedProgress.push(p)
    }
    expect(finishedProgress).toEqual([])
  })

  it('bounds stalled opening book fetch by deadline without caching cancelled load as permanent miss', async () => {
    const afterE4 = playMoves([['e2', 'e4']])

    // First call: stalled fetch never resolves; deadline must interrupt and return fallback
    const neverFetch = vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
        })
    )

    const progress: AiProgress[] = []
    for await (const p of computeBestMoveProgress(afterE4, 2, 30)) {
      progress.push(p)
    }
    expect(progress.length).toBeGreaterThanOrEqual(1)
    const last = progress[progress.length - 1]
    expect(last.bestMove).not.toBeNull()
    expect(['fallback', 'search']).toContain(last.source)
    neverFetch.mockRestore()

    // Later normal lookup succeeds (stalled fetch was NOT cached as an empty JSON miss)
    const okFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      json: async () => ({
        lines: [{ moves: ['e2e4', 'e7e5'], side: 'black', style: 'balanced' }],
      }),
    } as Response)
    const bookMove = await openingBook.getBookMove(afterE4)
    expect(bookMove).toEqual({ from: 'e7', to: 'e5' })
    expect(okFetch).toHaveBeenCalled()
  })

  it('keeps the in-check search budget inside a hard clock cap', async () => {
    const checked = playMoves([
      ['e2', 'e4'],
      ['f7', 'f6'],
      ['d1', 'h5'],
    ])
    expect(checked.gameStatus).toBe('check')
    const cap = 1000
    const input = moveTimeWithinCap(checked, cap)
    expect(input).toBeLessThan(cap)
    const progress: AiProgress[] = []
    for await (const step of computeBestMoveProgress(checked, 1, input)) progress.push(step)
    expect(progress.length).toBeGreaterThan(0)
    expect(progress.every(step => step.timeBudgetMs <= cap)).toBe(true)
  })
})
