import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { axe } from 'jest-axe'
import ChessGame from '../ChessGame'
import { PLAYER_SESSION_KEY } from '../../utils/playerIdentity'

const TODAY = new Date('2026-09-23T12:00:00Z')

function clickSquare(label: RegExp) {
  fireEvent.click(screen.getByLabelText(label))
}

function playHint() {
  fireEvent.click(screen.getByRole('button', { name: 'Hint' }))
  const hint = screen.getByText(/Move from ([a-h][1-8]) to ([a-h][1-8])/)
  const from = hint.textContent!.slice('Move from '.length, 'Move from '.length + 2)
  const to = hint.textContent!.slice(-2)
  clickSquare(new RegExp(`^${from} `))
  clickSquare(new RegExp(`^${to} `))
}

describe('daily puzzle on the board', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TODAY)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows today\'s mate, rejects a wrong move, then counts one streak when the hint line mates', async () => {
    const { container, unmount } = render(<ChessGame />)

    expect(screen.getByRole('region', { name: "Today's puzzle" })).toBeInTheDocument()
    expect(screen.getByText('Mate in 1 for White')).toBeInTheDocument()
    expect(screen.getByText('0 days in a row')).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()

    fireEvent.click(screen.getByRole('button', { name: "Solve today's puzzle" }))
    expect(screen.queryByRole('button', { name: /Flip board/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByLabelText(/white king/i))
    const kingMove = document.querySelector('.chess-square-valid-move')
    expect(kingMove).toBeTruthy()
    fireEvent.click(kingMove!)
    expect(screen.getByText('Try again.')).toBeInTheDocument()

    playHint()
    expect(screen.getByText('Win!')).toBeInTheDocument()
    expect(screen.getByText('1 day in a row')).toBeInTheDocument()
    expect(screen.queryByText(/7-day streak/)).not.toBeInTheDocument()

    unmount()
    render(<ChessGame />)
    expect(screen.getByText('1 day in a row')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'Medium' }))
    expect(screen.getByText('Mate in 2 for White')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Review 2026-09-22' }))
    expect(screen.getByRole('region', { name: 'Puzzle for 2026-09-22' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Solve this puzzle' })).toBeInTheDocument()
  })

  it('shows the seven-day badge for today and does not count a reviewed day', () => {
    localStorage.setItem(
      PLAYER_SESSION_KEY,
      JSON.stringify({
        id: 'a1b2c3d4-e5f6-4789-a012-3456789abcde',
        displayName: 'Ada',
        anonymous: true,
        rated: false,
        dailyPuzzle: { streak: 6, lastSolvedDate: '2026-09-22' },
      })
    )

    render(<ChessGame />)
    expect(screen.getByText('6 days in a row')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: "Solve today's puzzle" }))
    playHint()
    expect(screen.getByText('Win!')).toBeInTheDocument()
    expect(screen.getByText('7 days in a row')).toBeInTheDocument()
    expect(screen.getByText(/7-day streak/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Review 2026-09-22' }))
    playHint()
    expect(screen.getByText('Win!')).toBeInTheDocument()
    expect(screen.getByText('7 days in a row')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Back to the game' }))
    expect(screen.getByLabelText('e2 white pawn')).toBeInTheDocument()
  })
})
