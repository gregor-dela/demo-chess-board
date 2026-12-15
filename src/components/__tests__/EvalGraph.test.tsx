import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import EvalGraph from '../EvalGraph'
import type { EvalPoint } from '../../utils/evalDisplay'

const quietGame = (): EvalPoint[] =>
  Array.from({ length: 40 }, (_, index) => ({
    moveNumber: index + 1,
    notation: index === 11 ? 'Nf6' : 'e4',
    prevEvalCp: index === 11 ? 40 : 0,
    evalCp: index === 11 ? -30 : 40,
  }))

describe('EvalGraph', () => {
  it('plots 40 moves on a -2 to +2 axis', () => {
    render(<EvalGraph points={quietGame()} />)

    expect(screen.getByRole('region', { name: /evaluation graph/i })).toBeInTheDocument()
    expect(screen.getByText('+2')).toBeInTheDocument()
    expect(screen.getByText('-2')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^evaluation /i })).toHaveLength(40)
  })

  it('shows the move number and eval on hover and on focus', () => {
    render(<EvalGraph points={quietGame()} />)

    const point = screen.getByRole('button', { name: /evaluation 12/i })
    fireEvent.mouseEnter(point)
    expect(screen.getByRole('tooltip')).toHaveTextContent(
      'Move 12: Nf6 — eval +0.40 → -0.30 (change -0.70)'
    )

    fireEvent.mouseLeave(point)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    fireEvent.focus(point)
    expect(screen.getByRole('tooltip')).toHaveTextContent('Move 12')
    expect(screen.getByRole('tooltip')).toHaveTextContent('-0.30')

    fireEvent.blur(point)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('expands the axis past two pawns and draws no line for a single point', () => {
    const { rerender } = render(<EvalGraph points={[{
      moveNumber: 1,
      notation: 'e4',
      prevEvalCp: 0,
      evalCp: 250,
    }]} />)

    expect(screen.getByText('+2.50')).toBeInTheDocument()
    expect(screen.getByText('-2')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^evaluation /i })).toHaveLength(1)

    rerender(<EvalGraph points={[]} />)
    expect(screen.getByText('+2')).toBeInTheDocument()
    expect(screen.getByText('-2')).toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: /^evaluation /i })).toHaveLength(0)
  })
})
