import { render, screen, within } from '@testing-library/react'
import GameControls from '../GameControls'
import { baseGameState } from '../../test/chessTestUtils'
import type { ChessPiece, Move } from '../../types/chess'

const piece: ChessPiece = { type: 'pawn', color: 'white', hasMoved: true }

const move: Move = {
  from: 'e2',
  to: 'e4',
  piece,
  notation: 'e4',
  timestamp: new Date('2026-12-15T12:00:00.000Z'),
  prevHasMoved: false,
  prevCastlingRights: {
    white: { kingSide: true, queenSide: true },
    black: { kingSide: true, queenSide: true },
  },
  annotation: 'book',
}

const handlers = {
  onResetGame: () => {},
  onUndoMove: () => {},
  onRedoMove: () => {},
  onToggleOrientation: () => {},
  onToggleMode: () => {},
  onSetAiSettings: () => {},
  onPreviewMove: () => {},
  onSetBoardTheme: () => {},
  onRetryAI: () => {},
}

describe('move annotation in the history', () => {
  test('shows Book beside the SAN and leaves the SAN itself unchanged', () => {
    render(
      <GameControls
        {...handlers}
        gameState={baseGameState({ moveHistory: [move] })}
      />
    )

    const row = screen.getByRole('button', { name: /Move 1: e4, e2 to e4, Book/i })
    expect(within(row).getByText('e4')).toBeInTheDocument()
    expect(within(row).getByText('Book')).toBeInTheDocument()
    expect(within(row).getByText('⟳')).toBeInTheDocument()
    expect(row).not.toHaveTextContent('e4?!')
  })
})
