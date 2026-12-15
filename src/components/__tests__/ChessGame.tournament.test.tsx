import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ChessGame from '../ChessGame'
import { handleRoomHttp } from '../../rooms/http'
import { RoomService } from '../../rooms/service'
import { RoomStore } from '../../rooms/store'
import { handleTournamentHttp } from '../../tournaments/http'
import { TournamentDirector } from '../../tournaments/director'
import { createAnonymousPlayer, renamePlayer } from '../../utils/playerIdentity'

describe('ChessGame tournament', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    window.localStorage.clear()
  })

  it('registers the guest and shows the pairing after the field is full enough to start', async () => {
    const rooms = new RoomService(new RoomStore(), { pin: () => '123456', code: () => 'abc234' })
    const director = new TournamentDirector(rooms, () => 'open1')
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) as unknown : undefined
      const headers = init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)
        ? init.headers
        : undefined
      const result = url.includes('/api/tournaments')
        ? await handleTournamentHttp({ method: init?.method, url, body, headers }, director, 1_000)
        : await handleRoomHttp({ method: init?.method, url, body }, rooms, 1_000)
      return new Response(JSON.stringify(result.body), { status: result.status })
    }))

    render(<ChessGame />)
    fireEvent.click(screen.getByRole('button', { name: 'Open tournament' }))
    expect(await screen.findByText('0 / 100 registered')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Register' }))
    expect(await screen.findByText('1 / 100 registered')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Start tournament' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The tournament request was not valid.')

    const id = (screen.getByLabelText('Tournament id') as HTMLInputElement).value
    const second = renamePlayer(createAnonymousPlayer('00000000-0000-4000-8000-00000000000b'), 'Bea')
    if (!second) throw new Error('fixture')
    const joined = await handleTournamentHttp({
      method: 'POST',
      url: `/api/tournaments/${id}/register`,
      body: { playerId: second.id, displayName: second.displayName },
    }, director, 1_000)
    expect(joined.status).toBe(200)
    fireEvent.click(screen.getByRole('button', { name: 'Start tournament' }))
    expect(await screen.findByText(/You play/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open your game' }))
    expect(await screen.findByText(/White \d+:\d+/)).toBeInTheDocument()
    expect(screen.getByText('Standings')).toBeInTheDocument()
  })
})
