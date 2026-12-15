import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'jest-axe'
import { describe, expect, it } from 'vitest'
import type { GameClient } from '../../rooms/client'
import { RoomService } from '../../rooms/service'
import { RoomStore } from '../../rooms/store'
import type { Square } from '../../types/chess'
import GameReplay from '../GameReplay'

const PIN = '372159'
const WHITE = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'
const BLACK = 'b2c3d4e5-f6a7-4890-b123-456789abcdef'
const ID = '11111111-1111-4111-8111-111111111111'

async function mate() {
  const service = new RoomService(new RoomStore(), {
    pin: () => PIN,
    code: () => 'abc234',
    gameId: () => ID,
  })
  const now = Date.UTC(2026, 11, 15)
  await service.create({ now, timeControlMs: 60_000 })
  await service.join({ code: 'abc234', pin: PIN, playerId: WHITE, now })
  await service.join({ code: 'abc234', pin: PIN, playerId: BLACK, now })
  const moves: Array<[string, Square, Square]> = [
    [WHITE, 'e2', 'e4'],
    [BLACK, 'e7', 'e5'],
    [WHITE, 'd1', 'h5'],
    [BLACK, 'b8', 'c6'],
    [WHITE, 'f1', 'c4'],
    [BLACK, 'g8', 'f6'],
    [WHITE, 'h5', 'f7'],
  ]
  let revision = 0
  for (const [playerId, from, to] of moves) {
    const response = await service.move({
      code: 'abc234',
      playerId,
      from,
      to,
      expectedRevision: revision,
      now: now + revision + 1,
    })
    if (!response.ok) throw new Error('move failed')
    revision = response.view.revision
  }
  const listed = service.listGames(WHITE)
  if (!listed.ok || !('games' in listed) || !listed.games[0]) throw new Error('missing game')
  return listed.games[0]
}

describe('Game replay', () => {
  it('opens on the final position and walks back to the start without a login', async () => {
    const user = userEvent.setup()
    const game = await mate()
    const client: GameClient = {
      list: async () => ({ ok: true, games: [] }),
      read: async () => ({ ok: true, game }),
    }
    const { container } = render(<GameReplay gameId={game.id} client={client} />)

    expect(await screen.findByLabelText(/f7\s+white queen/i)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Move 7 of 7. Result 1-0.')
    expect(screen.getByRole('button', { name: 'Next move' })).toBeDisabled()
    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument()
    const download = screen.getByRole('link', { name: 'Download PGN' })
    expect(download).toHaveAttribute('download', `game-${game.id}.pgn`)
    expect(decodeURIComponent(download.getAttribute('href')?.slice('data:text/vnd.chess-pgn,'.length) ?? '')).toContain('Qxf7#')

    const replay = screen.getByRole('region', { name: 'Game replay' })
    fireEvent.keyDown(replay, { key: 'ArrowLeft' })
    expect(await screen.findByLabelText(/h5\s+white queen/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/f7\s+black pawn/i)).toBeInTheDocument()

    for (let step = 0; step < 6; step += 1) {
      await user.click(screen.getByRole('button', { name: 'Previous move' }))
    }
    expect(screen.getByLabelText(/e2\s+white pawn/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/f7\s+white queen/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous move' })).toBeDisabled()

    for (let step = 0; step < 7; step += 1) {
      await user.click(screen.getByRole('button', { name: 'Next move' }))
    }
    expect(screen.getByLabelText(/f7\s+white queen/i)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Move 7 of 7')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('says when the shared game does not exist', async () => {
    const client: GameClient = {
      list: async () => ({ ok: true, games: [] }),
      read: async () => ({ ok: false, error: 'not_found' }),
    }
    render(<GameReplay gameId="eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" client={client} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('This game is not available.')
  })
})
