import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { initialGameState } from '../../hooks/gameReducer'
import type { RoomView } from '../../rooms/types'
import { position } from '../../test/chessTestUtils'
import RoomMatch from '../RoomMatch'

function view(overrides: Partial<RoomView> = {}): RoomView {
  return {
    code: 'abc234',
    status: 'playing',
    revision: 0,
    you: 'white',
    seats: { white: true, black: true },
    currentPlayer: 'white',
    gameStatus: 'active',
    board: initialGameState.board,
    castlingRights: initialGameState.castlingRights,
    enPassantTarget: null,
    halfMoveClock: 0,
    moves: [],
    clocks: { whiteMs: 60_000, blackMs: 60_000, turnStartedAt: 0 },
    resultReason: null,
    whiteRating: null,
    blackRating: null,
    ...overrides,
  }
}

describe('RoomMatch', () => {
  it('submits a legal move and ignores the opponent piece', () => {
    const onMove = vi.fn()
    render(<RoomMatch view={view()} onMove={onMove} />)

    fireEvent.click(screen.getByRole('button', { name: 'e7 black pawn' }))
    fireEvent.click(screen.getByRole('button', { name: 'e5 empty' }))
    expect(onMove).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'e2 white pawn' }))
    fireEvent.click(screen.getByRole('button', { name: 'e2 white pawn' }))
    fireEvent.click(screen.getByRole('button', { name: 'e4 empty' }))
    expect(onMove).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'e2 white pawn' }))
    fireEvent.click(screen.getByRole('button', { name: 'e5 empty' }))
    expect(onMove).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'd2 white pawn' }))
    fireEvent.click(screen.getByRole('button', { name: 'd4 empty' }))
    expect(onMove).toHaveBeenCalledWith({ from: 'd2', to: 'd4' })
  })

  it('asks for a promotion piece and sits black at the top of the board for white', () => {
    const onMove = vi.fn()
    const promoted = position({
      e7: { type: 'pawn', color: 'white', hasMoved: true },
      a1: { type: 'king', color: 'white', hasMoved: true },
      h8: { type: 'king', color: 'black', hasMoved: true },
    })
    const { rerender, container } = render(<RoomMatch view={view({ you: 'black', currentPlayer: 'black' })} onMove={onMove} />)
    expect(container.querySelector('[data-square]')?.getAttribute('data-square')).toBe('h1')
    fireEvent.click(screen.getByRole('button', { name: 'e7 black pawn' }))
    expect(onMove).not.toHaveBeenCalled()

    rerender(
      <RoomMatch
        view={view({ board: promoted.board, castlingRights: promoted.castlingRights, gameStatus: promoted.gameStatus })}
        onMove={onMove}
      />,
    )
    expect(container.querySelector('[data-square]')?.getAttribute('data-square')).toBe('a8')
    fireEvent.click(screen.getByRole('button', { name: 'e7 white pawn' }))
    fireEvent.click(screen.getByRole('button', { name: 'e8 empty' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onMove).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'e7 white pawn' }))
    fireEvent.click(screen.getByRole('button', { name: 'e8 empty' }))
    fireEvent.click(screen.getByRole('button', { name: 'White Queen' }))
    expect(onMove).toHaveBeenCalledWith({ from: 'e7', to: 'e8', promotion: 'queen' })
  })

  it('does not move while the room is waiting', () => {
    const onMove = vi.fn()
    render(<RoomMatch view={view({ status: 'waiting', seats: { white: true, black: false } })} onMove={onMove} />)
    fireEvent.click(screen.getByRole('button', { name: 'e2 white pawn' }))
    fireEvent.click(screen.getByRole('button', { name: 'e4 empty' }))
    expect(onMove).not.toHaveBeenCalled()
  })

  it('drops a piece onto a legal square', () => {
    const onMove = vi.fn()
    render(<RoomMatch view={view()} onMove={onMove} />)
    const data = {
      setData: vi.fn(),
      getData: () => 'e2',
      dropEffect: 'move',
      effectAllowed: 'move',
    }
    fireEvent.drop(screen.getByRole('button', { name: 'e4 empty' }), { dataTransfer: data })
    expect(onMove).toHaveBeenCalledWith({ from: 'e2', to: 'e4' })
  })
})
