import { describe, expect, test } from 'vitest'
import { gameReducer, initialGameState } from '../gameReducer'

const timestamp = new Date('2026-12-15T12:00:00.000Z')

function playE4() {
  const selected = gameReducer(initialGameState, { type: 'SELECT_SQUARE', square: 'e2', timestamp })
  return gameReducer(selected, { type: 'MAKE_MOVE', from: 'e2', to: 'e4', timestamp })
}

describe('move annotation on a played move', () => {
  test('keeps the SAN and the AI revision when it stores Book on e4', () => {
    const played = playE4()
    const next = gameReducer(played, {
      type: 'SET_MOVE_ANNOTATION',
      index: 0,
      from: 'e2',
      to: 'e4',
      annotation: 'book',
    })

    expect(next.moveHistory[0].notation).toBe('e4')
    expect(next.moveHistory[0].annotation).toBe('book')
    expect(next.aiRevision).toBe(played.aiRevision)
    expect(next.aiThinking).toBe(played.aiThinking)
  })

  test('drops a label for a move that is no longer the one at that index', () => {
    const played = playE4()
    const next = gameReducer(played, {
      type: 'SET_MOVE_ANNOTATION',
      index: 0,
      from: 'd2',
      to: 'd4',
      annotation: 'blunder',
    })

    expect(next).toBe(played)
    expect(next.moveHistory[0].notation).toBe('e4')
    expect(next.moveHistory[0].annotation).toBeUndefined()
  })
})
