import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ChessGame from '../ChessGame'

const playMove = (from: RegExp, to: RegExp) => {
  fireEvent.click(screen.getByLabelText(from))
  fireEvent.click(screen.getByLabelText(to))
}

describe('eval bar and graph on the board (issue #8)', () => {
  it('shows the static White score and keeps it when the board flips', () => {
    render(<ChessGame />)

    const meter = screen.getByRole('meter', { name: /evaluation from white/i })
    expect(meter).toHaveAttribute('aria-valuenow', '50')
    expect(meter).toHaveAttribute('aria-valuetext', '0.00')
    expect(meter).toHaveStyle({ flexDirection: 'column-reverse' })

    fireEvent.click(screen.getByRole('button', { name: /flip board/i }))

    const flipped = screen.getByRole('meter', { name: /evaluation from white/i })
    expect(flipped).toHaveAttribute('aria-valuenow', '50')
    expect(flipped).toHaveAttribute('aria-valuetext', '0.00')
    expect(flipped).toHaveStyle({ flexDirection: 'column' })
  })

  it("shows Black wins after fool's mate", () => {
    render(<ChessGame />)

    playMove(/f2\s+white pawn/i, /f3\s+empty/i)
    playMove(/e7\s+black pawn/i, /e5\s+empty/i)
    playMove(/g2\s+white pawn/i, /g4\s+empty/i)
    playMove(/d8\s+black queen/i, /h4\s+empty/i)

    const meter = screen.getByRole('meter', { name: /evaluation from white/i })
    expect(meter).toHaveAttribute('aria-valuetext', 'Black wins')
    expect(meter).toHaveAttribute('aria-valuenow', '0')
  })

  it("shows White wins after scholar's mate", () => {
    render(<ChessGame />)

    playMove(/e2\s+white pawn/i, /e4\s+empty/i)
    playMove(/e7\s+black pawn/i, /e5\s+empty/i)
    playMove(/d1\s+white queen/i, /h5\s+empty/i)
    playMove(/b8\s+black knight/i, /c6\s+empty/i)
    playMove(/f1\s+white bishop/i, /c4\s+empty/i)
    playMove(/g8\s+black knight/i, /f6\s+empty/i)
    playMove(/h5\s+white queen/i, /f7\s+black pawn/i)

    const meter = screen.getByRole('meter', { name: /evaluation from white/i })
    expect(meter).toHaveAttribute('aria-valuetext', 'White wins')
    expect(meter).toHaveAttribute('aria-valuenow', '100')
  })

  it('adds a graph point for the move and removes it on undo', () => {
    render(<ChessGame />)

    playMove(/e2\s+white pawn/i, /e4\s+empty/i)

    const point = screen.getByRole('button', { name: /evaluation 1/i })
    fireEvent.focus(point)
    const tip = screen.getByRole('tooltip')
    expect(tip).toHaveTextContent('Move 1')
    expect(tip).toHaveTextContent('e4')
    expect(tip).toHaveTextContent('eval')

    fireEvent.click(screen.getByRole('button', { name: /undo move/i }))
    expect(screen.queryByRole('button', { name: /^evaluation /i })).not.toBeInTheDocument()
  })
})
