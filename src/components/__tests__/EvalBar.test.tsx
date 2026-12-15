import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import EvalBar from '../EvalBar'
import { scoreForMateIn } from '../../engine/mate'
import { evalBarModel } from '../../utils/evalDisplay'

const MATE_IN_3 = scoreForMateIn(3)

describe('EvalBar', () => {
  it('shows an even score as 50:50', () => {
    const model = evalBarModel({ whiteCp: 0, status: 'active', sideToMove: 'white' })
    render(<EvalBar model={model} orientation="whiteBottom" />)

    const meter = screen.getByRole('meter', { name: /evaluation from white/i })
    expect(meter).toHaveAttribute('aria-valuenow', '50')
    expect(meter).toHaveAttribute('aria-valuetext', '0.00')
    expect(screen.getByText('0.00')).toBeInTheDocument()
    expect(meter).toHaveStyle({ flexDirection: 'column-reverse' })
  })

  it('shows one pawn for White as 60:40', () => {
    const model = evalBarModel({ whiteCp: 100, status: 'active', sideToMove: 'white' })
    render(<EvalBar model={model} orientation="whiteBottom" />)

    const meter = screen.getByRole('meter', { name: /evaluation from white/i })
    expect(meter).toHaveAttribute('aria-valuenow', '60')
    expect(meter).toHaveAttribute('aria-valuetext', '+1.00')
    expect(screen.getByText('+1.00')).toBeInTheDocument()
  })

  it('shows a search mate in 3 as 99:01', () => {
    const model = evalBarModel({ whiteCp: MATE_IN_3, status: 'active', sideToMove: 'white' })
    render(<EvalBar model={model} orientation="whiteBottom" />)

    const meter = screen.getByRole('meter', { name: /evaluation from white/i })
    expect(meter).toHaveAttribute('aria-valuenow', '99')
    expect(meter).toHaveAttribute('aria-valuetext', '+M3')
  })

  it('does not change the score when the board is flipped', () => {
    const model = evalBarModel({ whiteCp: 100, status: 'active', sideToMove: 'white' })
    const { rerender } = render(<EvalBar model={model} orientation="whiteBottom" />)
    const before = screen.getByRole('meter').getAttribute('aria-valuetext')

    rerender(<EvalBar model={model} orientation="blackBottom" />)

    const meter = screen.getByRole('meter')
    expect(meter).toHaveAttribute('aria-valuetext', before)
    expect(meter).toHaveAttribute('aria-valuenow', '60')
    expect(meter).toHaveStyle({ flexDirection: 'column' })
  })
})
