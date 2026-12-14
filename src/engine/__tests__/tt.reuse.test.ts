import { beforeEach, describe, expect, test } from 'vitest'
import type { GameState } from '../../types/chess'
import { NO_CASTLING_RIGHTS, position } from '../../test/chessTestUtils'
import { applyEngineMove, generatePositionKey } from '../../utils/chessUtils'
import {
  extractPrincipalVariation,
  resetSearchGlobals,
  search,
  type RepetitionContext,
} from '../search'
import { createSearchStats, type SearchLimits, type SearchStats } from '../searchLimits'
import { zobristHash, type TTEntry } from '../zobrist'

function limits(stats?: SearchStats): SearchLimits {
  return { deadline: Number.POSITIVE_INFINITY, now: () => 0, stats }
}

function repetition(history: Record<string, number>, rootToken: number): RepetitionContext {
  return { history, path: new Map(), rootToken }
}

function queenEnding(): GameState {
  return position(
    {
      e1: { type: 'king', color: 'white', hasMoved: true },
      d1: { type: 'queen', color: 'white', hasMoved: true },
      e5: { type: 'king', color: 'black', hasMoved: true },
    },
    'white',
    0
  )
}

function mateInOne(): GameState {
  return position(
    {
      f6: { type: 'king', color: 'white', hasMoved: true },
      g6: { type: 'queen', color: 'white', hasMoved: true },
      h8: { type: 'king', color: 'black', hasMoved: true },
    },
    'white',
    0
  )
}

function rookEnding(): GameState {
  return position(
    {
      e1: { type: 'king', color: 'white', hasMoved: true },
      a1: { type: 'rook', color: 'white', hasMoved: true },
      e8: { type: 'king', color: 'black', hasMoved: true },
    },
    'white',
    0
  )
}

function rootKey(state: GameState): bigint {
  return zobristHash(state.board, state.currentPlayer, state.castlingRights, state.enPassantTarget)
}

function scoredRoot(tt: Map<bigint, TTEntry>, state: GameState): Exclude<TTEntry, { terminal: true }> {
  const entry = tt.get(rootKey(state))
  if (!entry || entry.terminal) throw new Error('expected a scored root entry')
  return entry
}

describe('transposition table reuse across searches', () => {
  beforeEach(() => {
    resetSearchGlobals()
  })

  test('reuses an exact score when only the search token changes', () => {
    const state = mateInOne()
    const history = state.positionCounts
    const coldStats = createSearchStats()
    const cold = search(
      state.board, 'white', NO_CASTLING_RIGHTS, null,
      2, -Infinity, Infinity, new Map(), 0, 0, repetition(history, 1), limits(coldStats)
    )
    expect(cold).toMatchObject({ move: { from: 'g6', to: 'g7' }, score: 99999 })
    expect(coldStats.qNodes).toBeGreaterThan(0)

    const tt = new Map<bigint, TTEntry>()
    resetSearchGlobals()
    search(
      state.board, 'white', NO_CASTLING_RIGHTS, null,
      2, -Infinity, Infinity, tt, 0, 0, repetition(history, 2), limits()
    )
    const warmStats = createSearchStats()
    resetSearchGlobals()
    const warm = search(
      state.board, 'white', NO_CASTLING_RIGHTS, null,
      2, -Infinity, Infinity, tt, 0, 0, repetition({ ...history }, 3), limits(warmStats)
    )
    expect(warm).toEqual(cold)
    expect(warmStats.qNodes).toBe(0)
    expect(warmStats.nodes).toBeLessThan(coldStats.nodes)
    expect(warmStats.ttPositionHits).toBeGreaterThan(0)
    expect(warmStats.ttScoreReuses).toBeGreaterThan(0)
    expect(warmStats.ttCutoffs).toBe(0)

    const line = extractPrincipalVariation(
      state.board, 'white', NO_CASTLING_RIGHTS, null, tt, 2, 0, repetition(history, 4)
    )
    expect(line[0]).toEqual(cold.move)
    expect(extractPrincipalVariation(
      state.board, 'white', NO_CASTLING_RIGHTS, null, tt, 2, 0,
      repetition({ ...history, 'other-game': 1 }, 4)
    )).toEqual([])
  })

  test('returns a stored exact score from the earlier draw state', () => {
    const state = queenEnding()
    const history = { ...state.positionCounts }
    const tt = new Map<bigint, TTEntry>()
    search(
      state.board, 'white', state.castlingRights, null,
      2, -Infinity, Infinity, tt, 0, 0, repetition(history, 1), limits()
    )
    tt.set(rootKey(state), { ...scoredRoot(tt, state), score: 22222 })
    const reused = search(
      state.board, 'white', state.castlingRights, null,
      2, -Infinity, Infinity, tt, 0, 0, repetition(history, 2), limits()
    )
    expect(reused.score).toBe(22222)
  })

  test('cuts off on a lower or upper bound only for the same draw state', () => {
    const state = queenEnding()
    const history = { ...state.positionCounts }
    const tt = new Map<bigint, TTEntry>()
    search(
      state.board, 'white', state.castlingRights, null,
      1, -Infinity, Infinity, tt, 0, 0, repetition(history, 1), limits()
    )
    const key = rootKey(state)
    tt.set(key, { ...scoredRoot(tt, state), bound: 'lower', score: 22222 })
    const saved = scoredRoot(tt, state)

    const lowStats = createSearchStats()
    const low = search(
      state.board, 'white', state.castlingRights, null,
      1, -Infinity, 100, tt, 0, 0, repetition(history, 2), limits(lowStats)
    )
    expect(low.score).toBe(22222)
    expect(lowStats.ttCutoffs).toBeGreaterThan(0)
    expect(lowStats.ttScoreReuses).toBe(0)

    const other = search(
      state.board, 'white', state.castlingRights, null,
      1, -Infinity, 100, tt, 0, 0, repetition({ ...history, 'other-game': 1 }, 3), limits()
    )
    expect(other.score).not.toBe(22222)

    tt.set(key, { ...saved, bound: 'upper', score: -22222 })
    const highStats = createSearchStats()
    const high = search(
      state.board, 'white', state.castlingRights, null,
      1, -100, Infinity, tt, 0, 0, repetition(history, 4), limits(highStats)
    )
    expect(high.score).toBe(-22222)
    expect(highStats.ttCutoffs).toBeGreaterThan(0)

    const quietStats = createSearchStats()
    const quietTt = new Map<bigint, TTEntry>([[key, { ...saved, bound: 'lower', score: 1 }]])
    const quiet = search(
      state.board, 'white', state.castlingRights, null,
      1, -Infinity, Infinity, quietTt, 0, 0, repetition(history, 5), limits(quietStats)
    )
    expect(quiet.score).not.toBe(1)
    expect(quietStats.ttCutoffs).toBe(0)
    expect(quietStats.ttScoreReuses).toBe(0)
    expect(quietStats.ttOrderingOnly).toBeGreaterThan(0)
    expect(quietStats.ttPositionHits).toBeGreaterThan(0)
  })

  test('orders with a stored move when the draw state does not match', () => {
    const state = queenEnding()
    const history = { ...state.positionCounts }
    const tt = new Map<bigint, TTEntry>()
    const first = search(
      state.board, 'white', state.castlingRights, null,
      2, -Infinity, Infinity, tt, 0, 0, repetition(history, 1), limits()
    )
    expect(first.move).toBeDefined()
    const applied = applyEngineMove(
      state.board, first.move!.from, first.move!.to, state.castlingRights, null
    )
    expect(applied).not.toBeNull()
    const nextClock = applied!.captured || applied!.moved.type === 'pawn' ? 0 : 1
    const childKey = zobristHash(applied!.board, 'black', applied!.nextRights, applied!.nextEnPassant)
    const stored = tt.get(childKey)
    expect(stored && !stored.terminal && stored.move).toBeTruthy()
    if (!stored || stored.terminal || !stored.move) return
    tt.set(childKey, { ...stored, score: 12345, bound: 'exact' })

    const nextHistory = {
      ...history,
      [generatePositionKey(applied!.board, 'black', applied!.nextRights, applied!.nextEnPassant)]:
        (history[generatePositionKey(applied!.board, 'black', applied!.nextRights, applied!.nextEnPassant)] ?? 0) + 1,
    }
    resetSearchGlobals()
    const stats = createSearchStats()
    const warm = search(
      applied!.board, 'black', applied!.nextRights, applied!.nextEnPassant,
      1, -Infinity, Infinity, tt, 0, nextClock, repetition(nextHistory, 2), limits(stats)
    )
    resetSearchGlobals()
    const cold = search(
      applied!.board, 'black', applied!.nextRights, applied!.nextEnPassant,
      1, -Infinity, Infinity, new Map(), 0, nextClock, repetition(nextHistory, 3), limits()
    )
    expect(warm.score).toBe(cold.score)
    expect(warm.score).not.toBe(12345)
    expect(stats.ttPositionHits).toBeGreaterThan(0)
    expect(stats.ttScoreReuses).toBe(0)
    expect(stats.ttCutoffs).toBe(0)
    expect(stats.ttOrderingOnly).toBeGreaterThan(0)
  })

  test('a shallower entry orders the next depth without supplying its score', () => {
    const state = mateInOne()
    const history = state.positionCounts
    const cold = search(
      state.board, 'white', NO_CASTLING_RIGHTS, null,
      2, -Infinity, Infinity, new Map(), 0, 0, repetition(history, 1), limits()
    )
    const tt = new Map<bigint, TTEntry>()
    resetSearchGlobals()
    search(
      state.board, 'white', NO_CASTLING_RIGHTS, null,
      1, -Infinity, Infinity, tt, 0, 0, repetition(history, 2), limits()
    )
    tt.set(rootKey(state), { ...scoredRoot(tt, state), score: 22222 })
    const stats = createSearchStats()
    resetSearchGlobals()
    const deeper = search(
      state.board, 'white', NO_CASTLING_RIGHTS, null,
      2, -Infinity, Infinity, tt, 0, 0, repetition(history, 3), limits(stats)
    )
    expect(deeper).toEqual(cold)
    expect(deeper.score).not.toBe(22222)
    expect(stats.ttPositionHits).toBeGreaterThan(0)
    expect(stats.ttOrderingOnly).toBeGreaterThan(0)
  })

  test('does not reuse a score at a different clock, repetition history, or null-move context', () => {
    const state = queenEnding()
    const history = { ...state.positionCounts }
    const tt = new Map<bigint, TTEntry>()
    search(
      state.board, 'white', state.castlingRights, null,
      1, -Infinity, Infinity, tt, 0, 0, repetition(history, 1), limits()
    )
    const key = rootKey(state)
    tt.set(key, { ...scoredRoot(tt, state), score: 22222 })
    const atClock99 = search(
      state.board, 'white', state.castlingRights, null,
      1, -Infinity, Infinity, tt, 0, 99, repetition(history, 2), limits()
    )
    expect(atClock99.score).toBe(0)

    const rook = rookEnding()
    const rookHistory = { ...rook.positionCounts }
    const rookTt = new Map<bigint, TTEntry>()
    const clean = search(
      rook.board, 'white', NO_CASTLING_RIGHTS, null,
      1, -Infinity, Infinity, rookTt, 0, 0, repetition(rookHistory, 1), limits()
    )
    expect(clean.move).toBeDefined()
    const child = applyEngineMove(rook.board, clean.move!.from, clean.move!.to, NO_CASTLING_RIGHTS, null)
    expect(child).not.toBeNull()
    const childPosition = generatePositionKey(child!.board, 'black', NO_CASTLING_RIGHTS, null)
    const repeated = { ...rookHistory, [childPosition]: 2 }
    const coldRepeated = search(
      rook.board, 'white', NO_CASTLING_RIGHTS, null,
      1, -Infinity, Infinity, new Map(), 0, 0, repetition(repeated, 2), limits()
    )
    rookTt.set(rootKey(rook), { ...scoredRoot(rookTt, rook), score: 22222 })
    const warmRepeated = search(
      rook.board, 'white', NO_CASTLING_RIGHTS, null,
      1, -Infinity, Infinity, rookTt, 0, 0, repetition(repeated, 3), limits()
    )
    expect(warmRepeated).toEqual(coldRepeated)
    expect(warmRepeated.score).not.toBe(22222)
    expect(warmRepeated.move).not.toEqual(clean.move)

    const isolated = new Map<bigint, TTEntry>()
    isolated.set(key, {
      depth: 4,
      score: 7777,
      bound: 'exact',
      halfMoveClock: 0,
      drawContext: 'null:',
      move: clean.move,
    })
    const real = search(
      state.board, 'white', state.castlingRights, null,
      1, -Infinity, Infinity, isolated, 0, 0, repetition(history, 4), limits()
    )
    expect(real.score).not.toBe(7777)
    expect(real.score).toBeGreaterThan(0)
  })

  test('reuses a terminal mate score on the next visit', () => {
    const state = mateInOne()
    const history = state.positionCounts
    const first = search(
      state.board, 'white', NO_CASTLING_RIGHTS, null,
      1, -Infinity, Infinity, new Map(), 0, 0, repetition(history, 1), limits()
    )
    expect(first.move).toEqual({ from: 'g6', to: 'g7' })
    const applied = applyEngineMove(state.board, 'g6', 'g7', NO_CASTLING_RIGHTS, null)
    expect(applied).not.toBeNull()
    const tt = new Map<bigint, TTEntry>()
    const mateScore = search(
      applied!.board, 'black', applied!.nextRights, applied!.nextEnPassant,
      1, -Infinity, Infinity, tt, 1, 1, repetition(history, 1), limits()
    ).score
    const stats = createSearchStats()
    const again = search(
      applied!.board, 'black', applied!.nextRights, applied!.nextEnPassant,
      1, -Infinity, Infinity, tt, 1, 1, repetition(history, 2), limits(stats)
    )
    expect(again.score).toBe(mateScore)
    expect(stats.ttPositionHits).toBe(1)
    expect(stats.ttScoreReuses).toBe(1)
  })
})
