import { describe, expect, test } from 'vitest'
import { evaluate } from '../../engine/evaluation'
import { applyMoveToState, createMoveFromState, redoMoveInState, undoMoveInState } from '../moveStateHelpers'
import { initialGameState } from '../gameReducer'
import type { GameState, Square } from '../../types/chess'

const play = (state: GameState, from: Square, to: Square): GameState => {
  const move = createMoveFromState(state, from, to)
  if (!move) throw new Error(`No move record for ${from}-${to}`)
  return applyMoveToState(state, move)
}

describe('stored evaluation on each move (issue #8)', () => {
  test('records the White score of the position after the move', () => {
    const after = play(initialGameState, 'e2', 'e4')
    expect(after.moveHistory[0].evalCp).toBe(
      -evaluate(after.board, after.currentPlayer, after.halfMoveClock)
    )
  })

  test('keeps the same score across undo and redo', () => {
    const after = play(initialGameState, 'e2', 'e4')
    const stored = after.moveHistory[0].evalCp
    expect(stored).toEqual(expect.any(Number))
    const undone = undoMoveInState(after, after.moveHistory[0])
    const redone = redoMoveInState(undone, undone.redoHistory[0])

    expect(redone.moveHistory[0].evalCp).toBe(stored)
  })
})
