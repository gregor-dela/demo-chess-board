import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'jest-axe'
import ChessGame from '../ChessGame'

describe('winning-move quiz', () => {
  it('grades a chosen move and reveals three hints before the algebraic move', async () => {
    const user = userEvent.setup()
    const { container } = render(<ChessGame />)

    await user.click(screen.getByRole('button', { name: 'Winning-move quiz' }))

    const coach = screen.getByRole('region', { name: 'Winning-move quiz' })
    expect(coach).toHaveFocus()
    expect(within(coach).getByRole('heading', { name: 'What is the winning move?' })).toBeInTheDocument()
    expect(within(coach).getByText('Mate in 1. Puzzle 1 of 10.')).toBeInTheDocument()
    expect(screen.getByText('Winning-move quiz')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Toggle game mode' })).not.toBeInTheDocument()
    expect(within(coach).queryByText(/Move a white piece/)).not.toBeInTheDocument()

    const hint = within(coach).getByRole('button', { name: 'Hint' })
    hint.focus()
    await user.keyboard('{Enter}')
    expect(within(coach).getByText('Move a white piece to the queenside.')).toBeInTheDocument()
    expect(within(coach).queryByText('Move the rook.')).not.toBeInTheDocument()

    await user.click(hint)
    expect(within(coach).getByText('Move the rook.')).toBeInTheDocument()
    expect(within(coach).queryByText(/The move is/)).not.toBeInTheDocument()

    await user.click(hint)
    expect(within(coach).getByText('The move is Ra8#.')).toHaveFocus()
    expect(hint).toBeDisabled()

    expect(within(coach).queryByText(/Back-rank mate/)).not.toBeInTheDocument()
    await user.click(within(coach).getByRole('button', { name: 'Explain the move' }))
    expect(within(coach).getByText(/Back-rank mate/)).toBeInTheDocument()

    await user.click(screen.getByLabelText('a1 white rook'))
    await user.click(screen.getByLabelText('a8 empty'))
    expect(within(coach).getByRole('status')).toHaveTextContent('Good')
    expect(screen.getByLabelText('a8 white rook')).toBeInTheDocument()

    await user.click(within(coach).getByRole('button', { name: 'Try again' }))
    expect(within(coach).queryByText(/Back-rank mate/)).not.toBeInTheDocument()
    await user.click(screen.getByLabelText('e1 white king'))
    await user.click(screen.getByLabelText('e2 empty'))
    expect(within(coach).getByRole('status')).toHaveTextContent('Blunder')

    await user.click(within(coach).getByRole('button', { name: 'Next puzzle' }))
    expect(within(coach).getByText('Mate in 1. Puzzle 2 of 10.')).toBeInTheDocument()
    expect(screen.getByLabelText('d1 white queen')).toBeInTheDocument()
    expect(within(coach).queryByText('Blunder')).not.toBeInTheDocument()

    const results = await axe(container)
    expect(results).toHaveNoViolations()

    await user.click(within(coach).getByRole('button', { name: 'Leave quiz' }))
    expect(screen.queryByRole('region', { name: 'Winning-move quiz' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Winning-move quiz' })).toHaveFocus()
    expect(screen.getByText('Player vs Player')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Toggle game mode' })).toBeInTheDocument()
    expect(screen.getByLabelText('e2 white pawn')).toBeInTheDocument()
  })
})
