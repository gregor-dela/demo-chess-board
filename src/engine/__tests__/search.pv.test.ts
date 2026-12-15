import { beforeEach, describe, expect, it } from 'vitest'
import { position } from '../../test/chessTestUtils'
import { applyEngineMove, generatePositionKey } from '../../utils/chessUtils'
import { extractPrincipalVariation, resetSearchGlobals, search, type RepetitionContext } from '../search'
import { zobristHash, type TTEntry } from '../zobrist'

// A promotion resets the clock and gives check, so Black has a reply even at clock 99.
function promotionLine() {
  const { board, castlingRights: rights, positionCounts } = position({
    b6: { type: 'king', color: 'white', hasMoved: true },
    a7: { type: 'pawn', color: 'white', hasMoved: true },
    h8: { type: 'king', color: 'black', hasMoved: true },
  }, 'white', 99)
  const ctx: RepetitionContext = { history: positionCounts, path: new Map(), rootToken: 7 }
  const tt = new Map<bigint, TTEntry>()
  const { move } = search(board, 'white', rights, null, 2, -Infinity, Infinity, tt, 0, 99, ctx)
  expect(move).toEqual({ from: 'a7', to: 'a8', promotion: 'queen' })
  const child = applyEngineMove(board, 'a7', 'a8', rights, null, { applyPromotion: true })!
  const key = zobristHash(child.board, 'black', child.nextRights, child.nextEnPassant)
  const reply = tt.get(key)
  if (!reply || reply.terminal || !reply.move) throw new Error('Expected a cached reply to promotion')
  const preview = (context = ctx, clock = 99) =>
    extractPrincipalVariation(board, 'white', rights, null, tt, 2, clock, context)
  return { preview, ctx, tt, key, reply, move }
}

describe('principal variation draw context', () => {
  beforeEach(resetSearchGlobals)

  it('follows a matching promotion and reply without changing the search path', () => {
    const { preview, ctx, reply, move } = promotionLine()
    expect(preview()).toEqual([move, reply.move])
    expect(ctx.path.size).toBe(0)
  })

  it('follows the same draw state from another search and ignores a different history, clock, or null-move subtree', () => {
    const { preview, ctx, move, reply } = promotionLine()
    expect(preview({ ...ctx, rootToken: 8 })).toEqual([move, reply.move])
    expect(preview({ ...ctx, rootToken: 8, history: { ...ctx.history, 'other-game': 1 } })).toEqual([])
    expect(preview(ctx, 98)).toEqual([])
    expect(preview({ ...ctx, synthetic: true })).toEqual([])
  })

  it('keeps only the valid prefix when the reply has a different path or clock', () => {
    const { preview, tt, key, reply, move } = promotionLine()
    tt.set(key, { ...reply, drawContext: reply.drawContext + ',extra=1' })
    expect(preview()).toEqual([move])
    tt.set(key, { ...reply, halfMoveClock: 1 })
    expect(preview()).toEqual([move])
  })

  it('stops at a third occurrence even if a cached reply exists', () => {
    // White must play Ka2 after ...Rh1+. The kings and rook can repeat via ...Rh2+ Ka1 Rh1+.
    const { board, castlingRights: rights, positionCounts } = position({
      a1: { type: 'king', color: 'white', hasMoved: true },
      c2: { type: 'king', color: 'black', hasMoved: true },
      h1: { type: 'rook', color: 'black', hasMoved: true },
    }, 'white', 9)
    const ctx: RepetitionContext = { history: positionCounts, path: new Map(), rootToken: 1 }
    const tt = new Map<bigint, TTEntry>()
    const { move } = search(board, 'white', rights, null, 2, -Infinity, Infinity, tt, 0, 9, ctx)
    expect(move).toEqual({ from: 'a1', to: 'a2' })
    expect(extractPrincipalVariation(board, 'white', rights, null, tt, 2, 9, ctx)).toHaveLength(2)
    const child = applyEngineMove(board, 'a1', 'a2', rights, null)!
    const repeated = generatePositionKey(child.board, 'black', child.nextRights, child.nextEnPassant)
    const withHistory = { ...ctx, history: { ...ctx.history, [repeated]: 2 } }
    expect(extractPrincipalVariation(board, 'white', rights, null, tt, 2, 9, withHistory)).toEqual([])

    const matched = new Map<bigint, TTEntry>()
    search(board, 'white', rights, null, 1, -Infinity, Infinity, matched, 0, 9, withHistory)
    const rootHash = zobristHash(board, 'white', rights, null)
    const storedRoot = matched.get(rootHash)
    const childHash = zobristHash(child.board, 'black', child.nextRights, child.nextEnPassant)
    const cachedReply = tt.get(childHash)
    if (!storedRoot || storedRoot.terminal || !cachedReply) throw new Error('expected a cached reply')
    matched.set(rootHash, { ...storedRoot, move })
    matched.set(childHash, cachedReply)
    expect(extractPrincipalVariation(board, 'white', rights, null, matched, 2, 9, withHistory)).toEqual([move])
  })
})
