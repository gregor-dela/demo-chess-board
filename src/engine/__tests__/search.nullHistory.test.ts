import { describe, expect, it, beforeEach } from 'vitest'
import { position } from '../../test/chessTestUtils'
import { generatePositionKey } from '../../utils/chessUtils'
import { resetSearchGlobals, search } from '../search'

describe('null-move repetition history', () => {
  beforeEach(resetSearchGlobals)

  // From this board with Black to move, replay Kf8 Kf1 Ke8 Ke1, then
  // Ke7 Kd1 Kd8 Ke1 Ke8. White is losing and cannot legally pass.
  const { board, castlingRights, positionCounts } = position({
    e1: { type: 'king', color: 'white', hasMoved: true },
    h1: { type: 'rook', color: 'white', hasMoved: true },
    e8: { type: 'king', color: 'black', hasMoved: true },
    b6: { type: 'queen', color: 'black', hasMoved: true },
    b7: { type: 'pawn', color: 'black', hasMoved: false },
  }, 'white', 9)
  const blackToMove = generatePositionKey(board, 'black', castlingRights, null)

  it.each([0, 1, 2])('does not turn a pass into a draw with %i occurrences in real history', count => {
    const history = { ...positionCounts, [blackToMove]: count }
    const path = new Map<string, number>([[blackToMove, 2 - count]])
    const narrow = search(board, 'white', castlingRights, null, 3, -1, 0, new Map(), 0, 9, { history, path })
    expect(narrow.score).toBeLessThan(0)
    expect(narrow.move).toBeDefined()
    expect(path.get(blackToMove)).toBe(2 - count)
    expect(history[blackToMove]).toBe(count)
  })
})
