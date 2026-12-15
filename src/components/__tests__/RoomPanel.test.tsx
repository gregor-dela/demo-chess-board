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
    clocks: { whiteMs: 300_000, blackMs: 300_000, turnStartedAt: 1_000 },
    resultReason: null,
    whiteRating: null,
    blackRating: null,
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

  it('shows each seat rating before the first move and lists the top players', () => {
    const { rerender } = render(
      <RoomPanel
        phase="match"
        now={0}
        error={null}
        onCreate={vi.fn()}
        onTakeSeat={vi.fn()}
        onSubmitPin={vi.fn()}
        view={view({
          moves: [],
          status: 'playing',
          currentPlayer: 'white',
          revision: 0,
          clocks: { whiteMs: 60_000, blackMs: 60_000, turnStartedAt: 0 },
          whiteRating: { rating: 1500, rd: 350 },
          blackRating: null,
        })}
        leaderboard={[
          { displayName: 'Ada', rating: 1600.4, rd: 200.2 },
          { displayName: 'Bea', rating: 1400, rd: 180 },
        ]}
      />,
    )

    expect(screen.getByText('White 1500 [350]')).toBeInTheDocument()
    expect(screen.getByText('Black Unrated')).toBeInTheDocument()
    const board = screen.getByRole('list', { name: 'Leaderboard' })
    expect(board).toHaveTextContent('Ada 1600 [200]')
    expect(board).toHaveTextContent('Bea 1400 [180]')

    rerender(
      <RoomPanel
        phase="match"
        now={1_000}
        error={null}
        onCreate={vi.fn()}
        onTakeSeat={vi.fn()}
        onSubmitPin={vi.fn()}
        view={view({
          moves: [],
          status: 'black_wins',
          resultReason: 'timeout',
          whiteRating: { rating: 1338, rd: 290 },
          blackRating: { rating: 1662, rd: 290 },
        })}
      />,
    )
    expect(screen.getByText('Time is up.')).toBeInTheDocument()
    expect(screen.queryByText('White 1338 [290]')).not.toBeInTheDocument()
    expect(screen.queryByText('Black 1662 [290]')).not.toBeInTheDocument()
  })
})
