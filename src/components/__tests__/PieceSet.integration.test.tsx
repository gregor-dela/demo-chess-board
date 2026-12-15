import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { initialGameState } from '../../hooks/gameReducer'
import { position } from '../../test/chessTestUtils'
import ChessGame from '../ChessGame'

const picker = () => screen.getByRole('combobox', { name: 'Piece set' })

function expectSvg(element: HTMLElement) {
  const svg = element.querySelector('svg')
  expect(svg).toHaveAttribute('aria-hidden', 'true')
  expect(svg).toHaveAttribute('focusable', 'false')
  expect(svg?.querySelector('path')).toBeInTheDocument()
  return svg!
}

describe('Piece set', () => {
  it('defaults to Unicode and switches all six pieces of each color without changing square names', async () => {
    const user = userEvent.setup()
    render(<ChessGame />)
    const board = screen.getByRole('group', { name: 'Chess board' })
    const theme = screen.getByRole('combobox', { name: 'Board theme' })
    const select = picker()
    expect(select).toHaveDisplayValue('Unicode')
    expect(screen.getByLabelText('e1 white king')).toHaveTextContent('♔')
    expect(screen.getByLabelText('e8 black king')).toHaveTextContent('♚')
    theme.focus()
    await user.tab()
    expect(select).toHaveFocus()
    await user.selectOptions(select, 'SVG')
    expect(board.querySelectorAll('svg')).toHaveLength(32)
    const colors = new Set()
    for (const color of ['white', 'black']) {
      const designs = new Set()
      for (const [file, type] of Object.entries({
        a: 'rook', b: 'knight', c: 'bishop', d: 'queen', e: 'king', f: 'pawn',
      })) {
        const rank = type === 'pawn' ? 2 : 1
        const square = file + (color === 'white' ? rank : 9 - rank)
        const button = within(board).getByRole('button', { name: square + ' ' + color + ' ' + type })
        const svg = expectSvg(button)
        designs.add(svg.innerHTML)
        colors.add(svg.getAttribute('fill'))
      }
      expect(designs.size).toBe(6)
    }
    expect(colors.size).toBe(2)
    await user.selectOptions(select, 'Unicode')
    expect(board.querySelector('svg')).toBeNull()
    expect(screen.getByLabelText('b8 black knight')).toHaveTextContent('♞')
  })

  it('keeps the turn, selection, history, theme and captures through a switch and preferences through reset', async () => {
    const user = userEvent.setup()
    render(<ChessGame />)
    await user.selectOptions(screen.getByLabelText('Board theme'), 'ocean')
    for (const square of ['e2', 'e4', 'd7', 'd5', 'e4', 'd5', 'g8']) {
      fireEvent.click(screen.getByLabelText(new RegExp('^' + square + ' ')))
    }
    const captured = screen.getByRole('listitem', { name: 'black pawn' })
    expect(captured).toHaveTextContent('♟')
    await user.selectOptions(picker(), 'SVG')
    expectSvg(captured)
    expectSvg(screen.getByLabelText('d5 white pawn'))
    expect(screen.getByLabelText('g8 black knight')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Black to move')).toBeInTheDocument()
    expect(screen.getByText('exd5')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Chess board' })).toHaveAttribute('data-board-theme', 'ocean')
    fireEvent.keyDown(screen.getByLabelText('f6 empty'), { key: 'Enter' })
    expectSvg(screen.getByLabelText('f6 black knight'))
    await user.click(screen.getByRole('button', { name: 'Reset game' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset Game' }))
    expect(picker()).toHaveDisplayValue('SVG')
    expect(screen.getByLabelText('Board theme')).toHaveValue('ocean')
    expectSvg(screen.getByLabelText('e2 white pawn'))
    expect(screen.queryByRole('listitem')).toBeNull()
  })

  it('uses the SVG in the native drag image and the queued move preview', () => {
    render(<ChessGame initialState={{
      ...initialGameState,
      pieceSet: 'svg',
      premove: { from: 'b1', to: 'c3', pieceType: 'knight', color: 'white' },
    }} />)
    const knight = screen.getByLabelText('b1 white knight')
    const ghost = screen.getByLabelText('c3 empty')
    expect(expectSvg(ghost).outerHTML).toEqual(expectSvg(knight).outerHTML)
    const draggable = knight.querySelector<HTMLElement>('[draggable="true"]')!
    const dataTransfer = { setDragImage: vi.fn(), setData: vi.fn() }
    fireEvent.dragStart(draggable, { dataTransfer })
    expect(dataTransfer.setDragImage).toHaveBeenCalledWith(draggable, expect.any(Number), expect.any(Number))
    expect(dataTransfer.setData).toHaveBeenCalledWith('text/plain', 'b1')
    expectSvg(draggable)
  })

  it('shows the chosen set in promotion options and on the resulting piece', async () => {
    const user = userEvent.setup()
    const state = position({
      a1: { type: 'king', color: 'white', hasMoved: true },
      e2: { type: 'pawn', color: 'black', hasMoved: true },
      h8: { type: 'king', color: 'black', hasMoved: true },
    }, 'black')
    render(<ChessGame initialState={state} />)
    await user.selectOptions(picker(), 'SVG')
    await user.click(screen.getByLabelText('e2 black pawn'))
    await user.click(screen.getByLabelText('e1 empty'))
    const dialog = within(screen.getByRole('dialog'))
    for (const type of ['Queen', 'Rook', 'Bishop', 'Knight']) {
      expectSvg(dialog.getByRole('button', { name: 'Black ' + type }))
    }
    await user.keyboard('{ArrowRight}{Enter}')
    expectSvg(screen.getByLabelText('e1 black rook'))
  })
})
