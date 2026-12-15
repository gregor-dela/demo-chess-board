import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { position } from '../../test/chessTestUtils'
import { useChessGame } from '../useChessGame'

describe('useChessGame move annotations', () => {
  test('labels a hung queen from the position that was on the board', async () => {
    const hungQueen = position({
      e1: { type: 'king', color: 'white', hasMoved: true },
      d1: { type: 'queen', color: 'white', hasMoved: true },
      e8: { type: 'king', color: 'black', hasMoved: true },
      f6: { type: 'knight', color: 'black', hasMoved: true },
    })
    const { result } = renderHook(() => useChessGame(hungQueen))

    act(() => {
      result.current.handleSquareClick('d1')
      result.current.handleSquareClick('h5')
    })

    await waitFor(() => {
      expect(result.current.gameState.moveHistory[0]?.annotation).toBe('blunder')
    })
    expect(result.current.gameState.moveHistory[0]?.notation).toBe('Qh5+')
  })
})
