import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { initialGameState } from '../../hooks/gameReducer'
import type { RoomView } from '../../rooms/types'
import RoomPanel from '../RoomPanel'

function view(overrides: Partial<RoomView> = {}): RoomView {
  return {
    code: 'abc234',
    status: 'playing',
    revision: 1,
    you: 'white',
    seats: { white: true, black: true },
    currentPlayer: 'black',
    gameStatus: 'active',
    board: initialGameState.board,
    castlingRights: initialGameState.castlingRights,
    enPassantTarget: null,
    halfMoveClock: 0,
    moves: [{
      from: 'e2',
      to: 'e4',
      notation: 'e4',
      piece: { type: 'pawn', color: 'white' },
    }],
    clocks: { whiteMs: 300_000, blackMs: 300_000, turnStartedAt: 1_000, perMove: false },
    resultReason: null,
    ...overrides,
  }
}

describe('RoomPanel', () => {
  it('creates a room, shows the share link, and takes a seat', () => {
    const onCreate = vi.fn()
    const onTakeSeat = vi.fn()
    const onSubmitPin = vi.fn()
    const { rerender } = render(
      <RoomPanel phase="lobby" now={0} error={null} onCreate={onCreate} onTakeSeat={onTakeSeat} onSubmitPin={onSubmitPin} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }))
    expect(onCreate).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Correspondence, 1 day' }))
    expect(onCreate).toHaveBeenLastCalledWith({ correspondence: true })

    rerender(
      <RoomPanel
        phase="creating"
        now={0}
        error={null}
        onCreate={onCreate}
        onTakeSeat={onTakeSeat}
        onSubmitPin={onSubmitPin}
      />,
    )
    expect(screen.getByRole('button', { name: 'Creating room…' })).toBeDisabled()

    rerender(
      <RoomPanel
        phase="invite"
        now={0}
        shareUrl="http://localhost:3000/game/abc234?pin=372159"
        pin="372159"
        error={null}
        onCreate={onCreate}
        onTakeSeat={onTakeSeat}
        onSubmitPin={onSubmitPin}
      />,
    )
    expect(screen.getByLabelText('Share link')).toHaveValue('http://localhost:3000/game/abc234?pin=372159')
    expect(screen.getByText('Pin 372159')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Take a seat' }))
    expect(onTakeSeat).toHaveBeenCalledOnce()
  })

  it('asks for a pin and shows the clocks, history, and result', () => {
    const onSubmitPin = vi.fn()
    const { rerender } = render(
      <RoomPanel phase="pin" now={0} error="That pin does not match this room." onCreate={vi.fn()} onTakeSeat={vi.fn()} onSubmitPin={onSubmitPin} />,
    )
    fireEvent.change(screen.getByLabelText('Room pin'), { target: { value: '372159' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join room' }))
    expect(onSubmitPin).toHaveBeenCalledWith('372159')
    expect(screen.getByRole('alert')).toHaveTextContent('That pin does not match this room.')

    rerender(
      <RoomPanel
        phase="match"
        now={1_000}
        view={view({ status: 'waiting', seats: { white: true, black: false }, currentPlayer: 'white' })}
        error={null}
        onCreate={vi.fn()}
        onTakeSeat={vi.fn()}
        onSubmitPin={onSubmitPin}
      />,
    )
    expect(screen.getByText('Waiting for the other player.')).toBeInTheDocument()

    rerender(
      <RoomPanel
        phase="match"
        now={61_000}
        view={view()}
        error={null}
        onCreate={vi.fn()}
        onTakeSeat={vi.fn()}
        onSubmitPin={onSubmitPin}
      />,
    )
    expect(screen.getByText('White 5:00')).toBeInTheDocument()
    expect(screen.getByText('Black 4:00')).toBeInTheDocument()

    rerender(
      <RoomPanel
        phase="match"
        now={0}
        view={view({
          currentPlayer: 'white',
          clocks: { whiteMs: 86_400_000, blackMs: 86_400_000, turnStartedAt: 0, perMove: true },
        })}
        error={null}
        onCreate={vi.fn()}
        onTakeSeat={vi.fn()}
        onSubmitPin={onSubmitPin}
      />,
    )
    expect(screen.getByText('1 day per move')).toBeInTheDocument()
    expect(screen.getByText('White 1 day')).toBeInTheDocument()
    expect(screen.getByText('Black 1 day')).toBeInTheDocument()
    expect(screen.getByText('e4')).toBeInTheDocument()

    rerender(
      <RoomPanel
        phase="match"
        now={61_000}
        view={view({ status: 'black_wins', resultReason: 'timeout', gameStatus: 'active' })}
        error={null}
        onCreate={vi.fn()}
        onTakeSeat={vi.fn()}
        onSubmitPin={onSubmitPin}
      />,
    )
    expect(screen.getByText('Time is up.')).toBeInTheDocument()

    rerender(
      <RoomPanel
        phase="match"
        now={61_000}
        view={view({ status: 'white_wins', resultReason: 'checkmate' })}
        error={null}
        onCreate={vi.fn()}
        onTakeSeat={vi.fn()}
        onSubmitPin={onSubmitPin}
      />,
    )
    expect(screen.getByText('Checkmate.')).toBeInTheDocument()

    rerender(
      <RoomPanel
        phase="match"
        now={61_000}
        view={view({ status: 'draw', resultReason: 'draw' })}
        error={null}
        onCreate={vi.fn()}
        onTakeSeat={vi.fn()}
        onSubmitPin={onSubmitPin}
      />,
    )
    expect(screen.getByText('Draw.')).toBeInTheDocument()

    rerender(
      <RoomPanel
        phase="joining"
        now={0}
        error={null}
        onCreate={vi.fn()}
        onTakeSeat={vi.fn()}
        onSubmitPin={onSubmitPin}
      />,
    )
    expect(screen.getByText('Joining room…')).toBeInTheDocument()
  })
})
