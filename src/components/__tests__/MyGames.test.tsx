import { render, screen } from '@testing-library/react'
import { axe } from 'jest-axe'
import { describe, expect, it } from 'vitest'
import type { GameClient } from '../../rooms/client'
import type { ArchivedGame } from '../../rooms/types'
import { PLAYER_SESSION_KEY, type PlayerStorage } from '../../utils/playerIdentity'
import MyGames from '../MyGames'

const WHITE = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'
const OLDER = '11111111-1111-4111-8111-111111111111'
const NEWER = '22222222-2222-4222-8222-222222222222'

function memory(initial: Record<string, string> = {}): PlayerStorage {
  const items = new Map(Object.entries(initial))
  return {
    getItem: (key) => (items.has(key) ? items.get(key)! : null),
    setItem: (key, value) => { items.set(key, value) },
    removeItem: (key) => { items.delete(key) },
  }
}

function game(id: string, result: ArchivedGame['result'], createdAt: string): ArchivedGame {
  return {
    id,
    whiteId: WHITE,
    blackId: 'b2c3d4e5-f6a7-4890-b123-456789abcdef',
    result,
    pgnText: `[Result "${result}"]\n\n${result}\n`,
    fenStart: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    createdAt,
    moves: [],
  }
}

function signedIn(): PlayerStorage {
  return memory({
    [PLAYER_SESSION_KEY]: JSON.stringify({
      id: WHITE,
      displayName: 'Ada',
      anonymous: true,
      rated: false,
    }),
  })
}

describe('My Games', () => {
  it('shows the signed-in player the result, date, download, and share link', async () => {
    const newer = game(NEWER, '1-0', '2026-12-15T00:00:00.000Z')
    const older = game(OLDER, '0-1', '2026-12-14T00:00:00.000Z')
    let asked = ''
    const client: GameClient = {
      list: async (playerId) => {
        asked = playerId
        return { ok: true, games: [newer, older] }
      },
      read: async () => ({ ok: false, error: 'not_found' }),
    }
    const { container } = render(<MyGames client={client} storage={signedIn()} />)

    expect(await screen.findByRole('heading', { name: 'My Games' })).toBeInTheDocument()
    expect(asked).toBe(WHITE)
    const results = screen.getAllByText(/^(1-0|0-1)$/)
    expect(results.map((item) => item.textContent)).toEqual(['1-0', '0-1'])
    expect(screen.getByText('2026-12-15')).toHaveAttribute('dateTime', newer.createdAt)
    expect(screen.getByText('2026-12-14')).toHaveAttribute('dateTime', older.createdAt)
    const downloads = screen.getAllByRole('link', { name: 'Download PGN' })
    expect(downloads[0]).toHaveAttribute('download', `game-${NEWER}.pgn`)
    expect(decodeURIComponent(downloads[0]?.getAttribute('href')?.slice('data:text/vnd.chess-pgn,'.length) ?? '')).toBe(newer.pgnText)
    expect(screen.getAllByRole('link', { name: 'Share' })[0]).toHaveAttribute('href', `/game/${NEWER}`)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('says when the player has no finished games', async () => {
    const client: GameClient = {
      list: async () => ({ ok: true, games: [] }),
      read: async () => ({ ok: false, error: 'not_found' }),
    }
    render(<MyGames client={client} storage={signedIn()} />)
    expect(await screen.findByText('No finished games.')).toBeInTheDocument()
  })

  it('says when the list cannot be loaded', async () => {
    const client: GameClient = {
      list: async () => ({ ok: false, error: 'bad_request' }),
      read: async () => ({ ok: false, error: 'not_found' }),
    }
    render(<MyGames client={client} storage={signedIn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('My games are unavailable.')
  })
})
