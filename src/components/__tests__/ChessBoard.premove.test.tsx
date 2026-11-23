import React, { useReducer } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import ChessBoard from '../ChessBoard'
import { gameReducer } from '../../hooks/gameReducer'
import type { GameState, Square } from '../../types/chess'
import { baseGameState, createEmptyBoard, setPiece } from '../../test/chessTestUtils'

const pvaiState = (overrides: Partial<GameState> = {}): GameState => {
  const board = createEmptyBoard()
  setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
  setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
  setPiece(board, 'e2', { type: 'pawn', color: 'white', hasMoved: false })
  setPiece(board, 'e7', { type: 'pawn', color: 'black', hasMoved: false })
  return baseGameState({
    board,
    mode: 'pvai',
    currentPlayer: 'black',
    aiSettings: { aiPlays: 'black' },
    ...overrides,
  })
}

const Harness: React.FC<{ initialState: GameState }> = ({ initialState }) => {
  const [state, dispatch] = useReducer(gameReducer, initialState)
  return (
    <ChessBoard
      gameState={state}
      onSquareClick={(square: Square) => dispatch({ type: 'SELECT_SQUARE', square })}
      onPieceDrop={(from: Square, to: Square) => dispatch({ type: 'MAKE_MOVE', from, to })}
      onDeselect={() => dispatch({ type: 'DESELECT_SQUARE' })}
    />
  )
}

describe('ChessBoard - premove', () => {
  it('označi izvor in cilj ter prikaže duh figuro', () => {
    const premove = { from: 'e2' as Square, to: 'e4' as Square, pieceType: 'pawn' as const, color: 'white' as const }
    const { container } = render(<Harness initialState={{ ...pvaiState(), premove, premoveNotice: 'set' }} />)

    expect(container.querySelector('[data-square="e2"]')).toHaveClass('chess-square-premove')
    expect(container.querySelector('[data-square="e4"]')).toHaveClass('chess-square-premove')
    expect(screen.getByTestId('premove-ghost-e4')).toBeInTheDocument()
  })

  it('brez premove ne označi polj', () => {
    const { container } = render(<Harness initialState={pvaiState()} />)
    expect(container.querySelectorAll('.chess-square-premove')).toHaveLength(0)
    expect(screen.queryByTestId('premove-ghost-e4')).toBeNull()
  })

  it('klik izvor → cilj med potezo AI nastavi premove', () => {
    const { container } = render(<Harness initialState={pvaiState()} />)

    fireEvent.click(container.querySelector('[data-square="e2"]')!)
    fireEvent.click(container.querySelector('[data-square="e4"]')!)

    expect(container.querySelector('[data-square="e2"]')).toHaveClass('chess-square-premove')
    expect(container.querySelector('[data-square="e4"]')).toHaveClass('chess-square-premove')
    expect(screen.getByTestId('premove-ghost-e4')).toBeInTheDocument()
  })
})
