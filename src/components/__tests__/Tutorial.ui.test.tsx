import { render, screen, fireEvent } from '@testing-library/react'
import { axe } from 'jest-axe'
import { vi } from 'vitest'
import ChessGame from '../ChessGame'
import GameControls from '../GameControls'
import { baseGameState } from '../../test/chessTestUtils'

function square(name: RegExp | string) {
  return screen.getByRole('button', { name })
}

describe('lesson panel', () => {
  it('rejects the wrong pawn and accepts e4', () => {
    render(<ChessGame />)

    fireEvent.click(screen.getByRole('button', { name: 'Lessons' }))
    expect(screen.getByTestId('tutorial-prompt')).toHaveTextContent('Move the pawn to e4.')

    fireEvent.click(square(/d2 white pawn/i))
    fireEvent.click(square(/d4 empty/i))
    expect(screen.getByTestId('tutorial-prompt')).toHaveTextContent('No, try again!')
    expect(square(/d2 white pawn/i)).toBeInTheDocument()
    expect(square(/e2 white pawn/i)).toBeInTheDocument()

    fireEvent.click(square(/e2 white pawn/i))
    fireEvent.click(square(/e4 empty/i))
    expect(screen.getByTestId('tutorial-prompt')).toHaveTextContent('Move the pawn to d5.')
    expect(screen.queryByText('No, try again!')).not.toBeInTheDocument()
  })

  it('offers continue and repeat after the pawn lesson', () => {
    render(<ChessGame />)
    fireEvent.click(screen.getByRole('button', { name: 'Lessons' }))

    fireEvent.click(square(/e2 white pawn/i))
    fireEvent.click(square(/e4 empty/i))
    fireEvent.click(square(/d7 black pawn/i))
    fireEvent.click(square(/d5 empty/i))
    fireEvent.click(square(/e4 white pawn/i))
    fireEvent.click(square(/d5 black pawn/i))
    fireEvent.click(screen.getByRole('button', { name: 'Next task' }))
    fireEvent.click(square(/e7 white pawn/i))
    fireEvent.click(square(/e8 empty/i))
    fireEvent.click(screen.getByRole('button', { name: 'White Queen' }))

    expect(screen.getByRole('button', { name: 'Continue to the next?' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Repeat?' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Repeat?' }))
    expect(screen.getByTestId('tutorial-prompt')).toHaveTextContent('Move the pawn to e4.')
    expect(square(/e2 white pawn/i)).toBeInTheDocument()
  })

  it('opens the rook lesson and returns to a new game', () => {
    render(<ChessGame />)
    fireEvent.click(screen.getByRole('button', { name: 'Lessons' }))
    fireEvent.click(screen.getByRole('button', { name: 'Lesson 2: The rook' }))

    expect(screen.getByTestId('tutorial-prompt')).toHaveTextContent('Move the rook up the file to a4.')

    fireEvent.click(screen.getByRole('button', { name: 'Back to game' }))
    expect(screen.getByRole('button', { name: 'Lessons' })).toBeInTheDocument()
    expect(square(/e2 white pawn/i)).toBeInTheDocument()
  })

  it('asks to finish when the last lesson is done', () => {
    const onContinueLesson = vi.fn()
    render(
      <GameControls
        gameState={baseGameState({
          mode: 'tutorial',
          tutorialLesson: 8,
          tutorialTaskIndex: 4,
        })}
        onResetGame={() => {}}
        onUndoMove={() => {}}
        onRedoMove={() => {}}
        onToggleOrientation={() => {}}
        onToggleMode={() => {}}
        onSetAiSettings={() => {}}
        onPreviewMove={() => {}}
        onSetBoardTheme={() => {}}
        onRetryAI={() => {}}
        onContinueLesson={onContinueLesson}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Finish?' }))
    expect(onContinueLesson).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Continue to the next?' })).not.toBeInTheDocument()
  })

  it('has no accessibility violations on the first lesson', async () => {
    const { container } = render(<ChessGame />)
    fireEvent.click(screen.getByRole('button', { name: 'Lessons' }))
    expect(await axe(container)).toHaveNoViolations()
  })
})
