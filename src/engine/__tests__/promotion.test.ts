import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import { search, resetSearchGlobals, extractPrincipalVariation } from '../search'
import { computeBestMove, resetTranspositionTable } from '../ai'
import * as openingBook from '../openingBook'
import { applyEngineMove } from '../../utils/chessUtils'
import { isKingInCheck } from '../../utils/moveValidation'
import { formatPrincipalVariation } from '../../utils/notation'
import { NO_CASTLING_RIGHTS, position, getPiece } from '../../test/chessTestUtils'
import type { TTEntry } from '../zobrist'

describe('engine promotion simulation and PV parity', () => {
  beforeEach(() => {
    resetSearchGlobals()
    resetTranspositionTable()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('promotion changes attacks: a7-a8=Q checks Black Kh8 and search returns explicit queen promotion', () => {
    const pos = position(
      {
        b6: { type: 'king', color: 'white', hasMoved: true },
        a7: { type: 'pawn', color: 'white', hasMoved: true },
        h8: { type: 'king', color: 'black', hasMoved: true },
      },
      'white'
    )

    const child = applyEngineMove(pos.board, 'a7', 'a8', NO_CASTLING_RIGHTS, null, {
      applyPromotion: true,
      promotionPiece: 'queen',
    })
    expect(child).not.toBeNull()
    expect(getPiece(child!.board, 'a8')?.type).toBe('queen')
    expect(isKingInCheck(child!.board, 'black')).toBe(true)

    const tt = new Map<bigint, TTEntry>()
    const res = search(pos.board, 'white', NO_CASTLING_RIGHTS, null, 2, -Infinity, Infinity, tt, 0, 0)
    expect(res.move).toEqual({ from: 'a7', to: 'a8', promotion: 'queen' })
    expect(res.score).toBeGreaterThan(700)

    const pv = extractPrincipalVariation(pos.board, 'white', NO_CASTLING_RIGHTS, null, tt, 3)
    expect(pv[0]).toEqual({ from: 'a7', to: 'a8', promotion: 'queen' })
    const san = formatPrincipalVariation(pv, pos.board, 'white', NO_CASTLING_RIGHTS, null, 1)
    expect(san).toContain('1. a8=Q')
  })

  test('capture promotion for both colors promotes to queen on the simulated board and in SAN/PV', () => {
    // White pawn a7 captures Black rook b8 -> axb8=Q
    const whiteCap = position(
      {
        e1: { type: 'king', color: 'white', hasMoved: true },
        a7: { type: 'pawn', color: 'white', hasMoved: true },
        h8: { type: 'king', color: 'black', hasMoved: true },
        b8: { type: 'rook', color: 'black', hasMoved: true },
      },
      'white'
    )
    const ttW = new Map<bigint, TTEntry>()
    const resW = search(whiteCap.board, 'white', NO_CASTLING_RIGHTS, null, 1, -Infinity, Infinity, ttW, 0, 0)
    expect(resW.move).toEqual({ from: 'a7', to: 'b8', promotion: 'queen' })
    const pvW = extractPrincipalVariation(whiteCap.board, 'white', NO_CASTLING_RIGHTS, null, ttW, 2)
    expect(formatPrincipalVariation(pvW, whiteCap.board, 'white', NO_CASTLING_RIGHTS, null, 1)).toContain('axb8=Q')

    // Black pawn h2 captures White rook g1 -> hxg1=Q
    const blackCap = position(
      {
        a1: { type: 'king', color: 'white', hasMoved: true },
        g1: { type: 'rook', color: 'white', hasMoved: true },
        e8: { type: 'king', color: 'black', hasMoved: true },
        h2: { type: 'pawn', color: 'black', hasMoved: true },
      },
      'black'
    )
    const ttB = new Map<bigint, TTEntry>()
    const resB = search(blackCap.board, 'black', NO_CASTLING_RIGHTS, null, 1, -Infinity, Infinity, ttB, 0, 0)
    expect(resB.move).toEqual({ from: 'h2', to: 'g1', promotion: 'queen' })
    const pvB = extractPrincipalVariation(blackCap.board, 'black', NO_CASTLING_RIGHTS, null, ttB, 2)
    expect(formatPrincipalVariation(pvB, blackCap.board, 'black', NO_CASTLING_RIGHTS, null, 1)).toContain('hxg1=Q')
  })

  test('forced Black promotion h2-h1 through real computeBestMove carries queen promotion', async () => {
    vi.spyOn(openingBook, 'getBookMove').mockResolvedValue(null)

    const pos = {
      ...position(
        {
          c6: { type: 'king', color: 'white', hasMoved: true },
          b6: { type: 'queen', color: 'white', hasMoved: true },
          a8: { type: 'king', color: 'black', hasMoved: true },
          h2: { type: 'pawn', color: 'black', hasMoved: true },
        },
        'black'
      ),
      mode: 'pvai' as const,
      aiSettings: {
        aiPlays: 'black' as const,
        depth: 1,
        moveTimeMs: 1200,
        style: 'balanced' as const,
      },
    }

    const best = await computeBestMove(pos, 1, 1200)
    expect(best).toEqual({ from: 'h2', to: 'h1', promotion: 'queen' })
  })
})
