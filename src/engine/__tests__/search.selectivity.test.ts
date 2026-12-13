import { describe, expect, test, beforeEach } from 'vitest'
import { search, resetSearchGlobals, type RepetitionContext } from '../search'
import { zobristHash, type TTEntry } from '../zobrist'
import type { SearchLimits, SearchTraceEvent } from '../searchLimits'
import { NO_CASTLING_RIGHTS, position } from '../../test/chessTestUtils'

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
