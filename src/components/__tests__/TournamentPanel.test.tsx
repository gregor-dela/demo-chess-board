import { fireEvent, render, screen } from '@testing-library/react'
import { axe } from 'jest-axe'
import { describe, expect, it, vi } from 'vitest'
import TournamentPanel from '../TournamentPanel'
import type { TournamentView } from '../../tournaments/director'

function view(overrides: Partial<TournamentView> = {}): TournamentView {
  return {
    id: 'open1',
    name: 'Open Tournament',
    status: 'registration',
    format: 'round_robin',
    timeControl: 'blitz',
    capacity: 100,
    registered: 1,
    rounds: 0,
    currentRound: 0,
    standings: [{ rank: 1, playerId: 'a', displayName: 'Ada', points: 0, buchholz: 0 }],
    pairings: [],
    byes: [],
    you: {
      registered: true,
      color: null,
      opponentId: null,
      opponentName: null,
      roomCode: null,
      pin: null,
      bye: false,
    },
    ...overrides,
  }
}

describe('TournamentPanel', () => {
  it('opens a Swiss tournament with the chosen clock and round count', () => {
    const onCreate = vi.fn()
    render(
      <TournamentPanel
        tournament={null}
        error={null}
        busy={false}
        onCreate={onCreate}
        onRegister={() => {}}
        onStart={() => {}}
        onOpenGame={() => {}}
      />,
    )
    fireEvent.change(screen.getByLabelText('Format'), { target: { value: 'swiss' } })
    fireEvent.change(screen.getByLabelText('Time control'), { target: { value: 'rapid' } })
    fireEvent.change(screen.getByLabelText('Rounds'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Open tournament' }))
    expect(onCreate).toHaveBeenCalledWith({ format: 'swiss', timeControl: 'rapid', rounds: 5 })
  })

  it('shows the live table, the pairing, and the game link', async () => {
    const onOpenGame = vi.fn()
    const { container } = render(
      <TournamentPanel
        tournament={view({
          status: 'running',
          rounds: 1,
          currentRound: 1,
          standings: [
            { rank: 1, playerId: 'b', displayName: 'Bea', points: 1, buchholz: 0 },
            { rank: 2, playerId: 'a', displayName: 'Ada', points: 0.5, buchholz: 0.5 },
          ],
          pairings: [{
            round: 1,
            whiteId: 'a',
            blackId: 'b',
            whiteName: 'Ada',
            blackName: 'Bea',
            roomCode: 'abc234',
            result: 'black',
          }],
          you: {
            registered: true,
            color: 'white',
            opponentId: 'b',
            opponentName: 'Bea',
            roomCode: 'abc234',
            pin: '123456',
            bye: false,
          },
        })}
        error="The games could not be opened. Try again."
        busy={false}
        onCreate={() => {}}
        onRegister={() => {}}
        onStart={() => {}}
        onOpenGame={onOpenGame}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Round 1 of 1')
    expect(screen.getByRole('alert')).toHaveTextContent('The games could not be opened. Try again.')
    expect(screen.getByText('You play white against Bea.')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Bea' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open your game' }))
    expect(onOpenGame).toHaveBeenCalledWith('abc234', '123456')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('lets a registered guest start, and tells a player who has a bye', () => {
    const onStart = vi.fn()
    const { rerender } = render(
      <TournamentPanel
        tournament={view()}
        error={null}
        busy={false}
        onCreate={() => {}}
        onRegister={() => {}}
        onStart={onStart}
        onOpenGame={() => {}}
      />,
    )
    expect(screen.getByRole('button', { name: 'Registered' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Start tournament' }))
    expect(onStart).toHaveBeenCalled()
    rerender(
      <TournamentPanel
        tournament={view({
          status: 'running',
          currentRound: 1,
          rounds: 3,
          you: {
            registered: true,
            color: null,
            opponentId: null,
            opponentName: null,
            roomCode: null,
            pin: null,
            bye: true,
          },
        })}
        error={null}
        busy={false}
        onCreate={() => {}}
        onRegister={() => {}}
        onStart={() => {}}
        onOpenGame={() => {}}
      />,
    )
    expect(screen.getByText('Bye this round.')).toBeInTheDocument()
    rerender(
      <TournamentPanel
        tournament={view({ status: 'done', rounds: 3, currentRound: 3 })}
        error={null}
        busy={false}
        onCreate={() => {}}
        onRegister={() => {}}
        onStart={() => {}}
        onOpenGame={() => {}}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Tournament complete')
  })
})
