import { describe, expect, test, beforeEach } from 'vitest'
import { search, resetSearchGlobals, reductionForMove, type RepetitionContext } from '../search'
import { zobristHash, type TTEntry } from '../zobrist'
import type { SearchLimits, SearchTraceEvent } from '../searchLimits'
import { NO_CASTLING_RIGHTS, parseFen, position } from '../../test/chessTestUtils'

describe('selective search — lone king replies', () => {
  beforeEach(() => {
    resetSearchGlobals()
  })

  const queenEnding = 'k7/8/8/8/8/8/8/2Q1K3 b - - 0 1'

  test.each([
    { name: 'black lone king', fen: queenEnding, ply: 1, expected: 2 },
    { name: 'white lone king', fen: 'k7/2r5/8/8/8/8/8/4K3 w - - 0 1', ply: 1, expected: 2 },
    { name: 'check extends only once', fen: 'k7/8/8/8/8/8/8/R3K3 b - - 0 1', ply: 1, expected: 2 },
    { name: 'lone king at root', fen: queenEnding, ply: 0, expected: 1 },
    { name: 'later reply', fen: queenEnding, ply: 3, expected: 1 },
    { name: 'attacker to move', fen: 'k7/8/8/8/8/8/8/2Q1K3 w - - 0 1', ply: 1, expected: 1 },
    { name: 'extra pawn', fen: 'k7/8/8/8/8/8/3P4/2Q1K3 b - - 0 1', ply: 1, expected: 1 },
  ])('searches $expected plies for $name', ({ fen, ply, expected }) => {
    const { board, turn, rights } = parseFen(fen)
    const tt = new Map<bigint, TTEntry>()
    const replies: number[] = []
    search(board, turn, rights, null, 1, -Infinity, Infinity, tt, ply, 0, undefined, {
      now: () => 0, deadline: Infinity,
      onNode: e => { if (e.ply === ply + 1) replies.push(e.depth) },
    })
    expect(new Set(replies)).toEqual(new Set([expected - 1]))
    expect(tt.get(zobristHash(board, turn, rights, null))?.depth).toBe(expected)
  })

  test.each(['B', 'N'])('a lone minor piece (%s) remains an immediate draw', piece => {
    const { board, turn, rights } = parseFen(`k7/8/8/8/8/8/8/2${piece}1K3 b - - 0 1`)
    const tt = new Map<bigint, TTEntry>()
    expect(search(board, turn, rights, null, 1, -Infinity, Infinity, tt, 1)).toEqual({ score: 0 })
    expect(tt.size).toBe(0)
  })

  test('the next iteration reuses the extended reply within the same root', () => {
    const { board, turn, rights } = parseFen(queenEnding)
    const tt = new Map<bigint, TTEntry>()
    const context: RepetitionContext = { rootToken: 1, history: {}, path: new Map() }
    // At ply one the depth-two and depth-three iterations request one and two plies.
    const first = search(board, turn, rights, null, 1, -Infinity, Infinity, tt, 1, 1, context)
    const visits: number[] = []
    const next = search(board, turn, rights, null, 2, -Infinity, Infinity, tt, 1, 1, context, {
      now: () => 0, deadline: Infinity, onNode: e => visits.push(e.ply),
    })
    expect(visits).toEqual([1])
    expect(next).toEqual(first)
  })
})

describe('selective search — null-move isolation', () => {
  beforeEach(() => {
    resetSearchGlobals()
  })

  test('synthetic passes never create a real draw, expire en passant, skip pawn-only endings, and do not pollute real TT', () => {
    // 1. Position with non-pawn material and an active en passant target d6
    const epPos = position(
      {
        e1: { type: 'king', color: 'white', hasMoved: true },
        a1: { type: 'rook', color: 'white', hasMoved: true },
        e5: { type: 'pawn', color: 'white', hasMoved: true },
        e8: { type: 'king', color: 'black', hasMoved: true },
        a8: { type: 'rook', color: 'black', hasMoved: true },
        d5: { type: 'pawn', color: 'black', hasMoved: true },
      },
      'white',
      0
    )

    const trace: SearchTraceEvent[] = []
    const limits: SearchLimits = {
      deadline: Number.POSITIVE_INFINITY,
      now: () => 0,
      onNode: (e) => trace.push(e),
    }
    const repCtx: RepetitionContext = { history: {}, path: new Map() }
    const tt = new Map<bigint, TTEntry>()

    search(epPos.board, 'white', NO_CASTLING_RIGHTS, 'd6', 3, -Infinity, Infinity, tt, 0, 0, repCtx, limits)

    // Any synthetic null-move node must see enPassant === null
    const nullNodes = trace.filter((e) => e.isNullMove)
    expect(nullNodes.length).toBeGreaterThan(0)
    for (const node of nullNodes) {
      expect(node.enPassant).toBeNull()
    }
    // Real path counts remain clean
    expect(repCtx.path.size).toBe(0)

    // No synthetic exact TT entry can be reused for a legal Black-to-move position on the same board
    const blackKey = zobristHash(epPos.board, 'black', NO_CASTLING_RIGHTS, null)
    const entry = tt.get(blackKey)
    if (entry && !entry.terminal) {
      expect(entry.drawContext.startsWith('null:')).toBe(true)
    }

    // 2. Pawn-only ending must skip null-move pruning (zugzwang protection)
    const pawnEnding = position(
      {
        e1: { type: 'king', color: 'white', hasMoved: true },
        e4: { type: 'pawn', color: 'white', hasMoved: true },
        e8: { type: 'king', color: 'black', hasMoved: true },
        e5: { type: 'pawn', color: 'black', hasMoved: true },
      },
      'white',
      0
    )
    const pawnTrace: SearchTraceEvent[] = []
    search(
      pawnEnding.board,
      'white',
      NO_CASTLING_RIGHTS,
      null,
      3,
      -Infinity,
      Infinity,
      new Map(),
      0,
      0,
      undefined,
      { deadline: Number.POSITIVE_INFINITY, now: () => 0, onNode: (e) => pawnTrace.push(e) }
    )
    expect(pawnTrace.filter((e) => e.isNullMove)).toHaveLength(0)

    // 3. Near-threshold half-move clock (99): synthetic pass must NOT fabricate a 50-move draw cutoff
    const nearClock = position(
      {
        e1: { type: 'king', color: 'white', hasMoved: true },
        d1: { type: 'queen', color: 'white', hasMoved: true },
        a2: { type: 'pawn', color: 'white', hasMoved: false },
        e8: { type: 'king', color: 'black', hasMoved: true },
        h8: { type: 'rook', color: 'black', hasMoved: true },
      },
      'white',
      99
    )
    const nearTrace: SearchTraceEvent[] = []
    const nearRes = search(
      nearClock.board,
      'white',
      NO_CASTLING_RIGHTS,
      null,
      3,
      -Infinity,
      Infinity,
      new Map(),
      0,
      99,
      { history: {}, path: new Map() },
      { deadline: Number.POSITIVE_INFINITY, now: () => 0, onNode: (e) => nearTrace.push(e) }
    )
    expect(nearTrace.filter((e) => e.isNullMove)).toHaveLength(0)
    expect(nearRes.score).toBeGreaterThan(0)
    expect(nearRes.move?.from).toBe('a2')
  })
})

describe('selective search — late-move reductions (LMR)', () => {
  beforeEach(() => {
    resetSearchGlobals()
  })

  test('late quiet move probes shallow first and verifies alpha improvements at full depth', () => {
    // Pure reduction thresholds
    expect(reductionForMove(4, 7, false)).toBe(2)
    expect(reductionForMove(5, 10, false)).toBe(2)
    expect(reductionForMove(3, 7, false)).toBe(0)
    expect(reductionForMove(4, 6, false)).toBe(0)
    expect(reductionForMove(4, 0, false)).toBe(0)
    expect(reductionForMove(4, 8, true)).toBe(0)

    // Trace a depth-4 search where early quiet moves (higher ranks) are passive while a late quiet move
    // (row 7 rook moving quietly to an open/attacking square) raises alpha and triggers full-depth verification.
    const quietPos = position(
      {
        a8: { type: 'king', color: 'black', hasMoved: true },
        e5: { type: 'bishop', color: 'black', hasMoved: true },
        a7: { type: 'pawn', color: 'black', hasMoved: false },
        b7: { type: 'pawn', color: 'black', hasMoved: false },
        b6: { type: 'knight', color: 'white', hasMoved: true },
        a5: { type: 'pawn', color: 'white', hasMoved: true },
        g2: { type: 'pawn', color: 'white', hasMoved: false },
        h2: { type: 'pawn', color: 'white', hasMoved: false },
        g1: { type: 'king', color: 'white', hasMoved: true },
        h1: { type: 'rook', color: 'white', hasMoved: true },
      },
      'white',
      0
    )

    const ply1Probes = new Map<number, number[]>()
    const traceLimits: SearchLimits = {
      deadline: Number.POSITIVE_INFINITY,
      now: () => 0,
      onNode: (e) => {
        if (e.ply === 1 && !e.isNullMove && e.moveIndex !== undefined) {
          const arr = ply1Probes.get(e.moveIndex) ?? []
          arr.push(e.depth)
          ply1Probes.set(e.moveIndex, arr)
        }
      },
    }

    const withLmr = search(quietPos.board, 'white', NO_CASTLING_RIGHTS, null, 4, -Infinity, Infinity, new Map(), 0, 0, undefined, traceLimits)

    // At least one late quiet move (index > 6) must probe reduced depth (1) BEFORE any full depth (3),
    // and at least one late quiet move that raises alpha must immediately verify at full depth (3).
    const lateIndices = Array.from(ply1Probes.keys()).filter((idx) => idx > 6)
    expect(lateIndices.length).toBeGreaterThan(0)
    let sawReducedFirst = false
    let sawReducedThenVerified = false
    for (const idx of lateIndices) {
      const depths = ply1Probes.get(idx)!
      if (depths[0] === 1) {
        sawReducedFirst = true
        if (depths.length > 1) {
          expect(depths[1]).toBe(3)
          sawReducedThenVerified = true
        }
      }
    }
    expect(sawReducedFirst).toBe(true)
    expect(sawReducedThenVerified).toBe(true)

    // Compare tactical mate-in-2 fixture against a reference search with LMR disabled
    const tactical = position(
      {
        h8: { type: 'king', color: 'black', hasMoved: true },
        f6: { type: 'king', color: 'white', hasMoved: true },
        a1: { type: 'queen', color: 'white', hasMoved: true },
      },
      'white',
      0
    )
    resetSearchGlobals()
    const tacticalLmr = search(tactical.board, 'white', NO_CASTLING_RIGHTS, null, 4, -Infinity, Infinity, new Map(), 0, 0)
    resetSearchGlobals()
    const tacticalNoLmr = search(
      tactical.board,
      'white',
      NO_CASTLING_RIGHTS,
      null,
      4,
      -Infinity,
      Infinity,
      new Map(),
      0,
      0,
      undefined,
      { deadline: Number.POSITIVE_INFINITY, now: () => 0, disableLmr: true }
    )
    expect(tacticalLmr.score).toBe(tacticalNoLmr.score)
    expect(withLmr.move).toBeDefined()
  })
})
