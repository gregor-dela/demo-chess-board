import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ChessGame from '../ChessGame'

describe('Keyboard-only moves', () => {
  it('switches pieces on a friendly square and clears selection after moving focus', async () => {
    const user = userEvent.setup()
    render(<ChessGame />)
    const pawn = screen.getByLabelText('e2 white pawn')
    const knight = screen.getByLabelText('g1 white knight')
    act(() => pawn.focus())
    await user.keyboard('{Enter}{ArrowDown}{ArrowRight}{ArrowRight} ')
    expect(knight).toHaveFocus()
    expect(knight).toHaveAttribute('aria-pressed', 'true')
    expect(pawn).not.toHaveAttribute('aria-pressed')

    await user.keyboard('{ArrowLeft}{ArrowUp}{ArrowUp}{Escape}')
    expect(screen.getByLabelText('f3 empty')).toHaveFocus()
    expect(knight).not.toHaveAttribute('aria-pressed')
  })

  it('allows selecting a piece and moving to a valid square with Enter key', async () => {
    const user = userEvent.setup()

    render(<ChessGame />)

    const from = await screen.findByLabelText(/e2\s+white pawn/i)
    const to = await screen.findByLabelText(/e4\s+empty/i)

    // Select the pawn at e2
    act(() => from.focus())
    await user.keyboard('{Enter}')

    // Move to e4
    act(() => to.focus())
    await user.keyboard('{Enter}')

    // Assert board updated
    expect(await screen.findByLabelText(/e4\s+white pawn/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/e2\s+empty/i)).toBeInTheDocument()
  })

  it('also works with Space key', async () => {
    const user = userEvent.setup()

    render(<ChessGame />)

    const from = await screen.findByLabelText(/d2\s+white pawn/i)
    const to = await screen.findByLabelText(/d4\s+empty/i)

    act(() => from.focus())
    await user.keyboard(' ')
    act(() => to.focus())
    await user.keyboard(' ')

    expect(await screen.findByLabelText(/d4\s+white pawn/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/d2\s+empty/i)).toBeInTheDocument()
  })

  it('deselects the selected piece with Escape', async () => {
    const user = userEvent.setup()

    render(<ChessGame />)

    const from = await screen.findByLabelText(/e2\s+white pawn/i)

    act(() => from.focus())
    await user.keyboard('{Enter}')
    expect(from).toHaveAttribute('aria-pressed', 'true')

    await user.keyboard('{Escape}')
    expect(from).not.toHaveAttribute('aria-pressed')
  })

  it('exposes only one tab stop on the board (roving tabindex)', async () => {
    render(<ChessGame />)
    await screen.findByLabelText(/e2\s+white pawn/i)

    const squares = Array.from(document.querySelectorAll('[data-square]'))
    const tabbable = squares.filter((s) => s.getAttribute('tabindex') === '0')

    expect(squares).toHaveLength(64)
    expect(tabbable).toHaveLength(1)
  })

  it('moves focus between squares with arrow keys', async () => {
    const user = userEvent.setup()

    render(<ChessGame />)

    const a1 = await screen.findByLabelText(/a1\s+white rook/i)
    act(() => a1.focus())
    await user.keyboard('{ArrowRight}')

    expect(screen.getByLabelText(/b1\s+white knight/i)).toHaveFocus()
  })
})
