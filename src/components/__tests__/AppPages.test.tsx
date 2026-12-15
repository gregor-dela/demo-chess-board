import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { GameClient } from '../../rooms/client'
import type { ArchivedGame } from '../../rooms/types'
import { PLAYER_SESSION_KEY, type PlayerStorage } from '../../utils/playerIdentity'
import AppPages from '../AppPages'

const WHITE = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'
const ID = '11111111-1111-4111-8111-111111111111'

function storage(): PlayerStorage {
  const items = new Map<string, string>([[
    PLAYER_SESSION_KEY,
    JSON.stringify({ id: WHITE, displayName: 'Ada', anonymous: true, rated: false }),
  ]])
  return {
    getItem: (key) => (items.has(key) ? items.get(key)! : null),
    setItem: (key, value) => { items.set(key, value) },
    removeItem: (key) => { items.delete(key) },
  }
}

function game(): ArchivedGame {
  return {
    id: ID,
    whiteId: WHITE,
    blackId: 'b2c3d4e5-f6a7-4890-b123-456789abcdef',
    result: '1-0',
    pgnText: '[Result "1-0"]\n\n1-0\n',
    fenStart: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    createdAt: '2026-12-15T00:00:00.000Z',
    moves: [],
  }
}

describe('app pages', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('keeps the board on a room link and splits the list from the replay', async () => {
    const saved = game()
    const client: GameClient = {
      list: async () => ({ ok: true, games: [saved] }),
      read: async () => ({ ok: true, game: saved }),
    }

    const play = render(<AppPages href="http://localhost:3000/" />)
    expect(screen.getByRole('link', { name: 'My Games' })).toHaveAttribute('href', '/games')
    expect(screen.getByRole('button', { name: 'Create room' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Replay' })).not.toBeInTheDocument()
    play.unmount()

    const room = render(<AppPages href="http://localhost:3000/game/abc234?pin=372159" />)
    expect(screen.getByRole('group', { name: /chess board/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'My Games' })).toHaveAttribute('href', '/games')
    expect(screen.queryByRole('heading', { name: 'Replay' })).not.toBeInTheDocument()
    room.unmount()

    const list = render(<AppPages href="http://localhost:3000/games" gameClient={client} storage={storage()} />)
    expect(await screen.findByRole('heading', { name: 'My Games' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create room' })).not.toBeInTheDocument()
    expect(await screen.findByText('1-0')).toBeInTheDocument()
    list.unmount()

    render(<AppPages href={`http://localhost:3000/game/${ID}`} gameClient={client} />)
    expect(await screen.findByRole('heading', { name: 'Replay' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'My Games' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create room' })).not.toBeInTheDocument()
  })
})
