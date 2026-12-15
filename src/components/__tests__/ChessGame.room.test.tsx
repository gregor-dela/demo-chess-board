import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ChessGame from '../ChessGame'
import { handleRoomHttp } from '../../rooms/http'
import { RoomService } from '../../rooms/service'
import { RoomStore } from '../../rooms/store'

describe('ChessGame play room', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    window.localStorage.clear()
  })

  it('creates a room from the panel and takes a seat', async () => {
    const service = new RoomService(new RoomStore(), { pin: () => '372159', code: () => 'abc234' })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) as unknown : undefined
      const result = await handleRoomHttp({ method: init?.method, url, body }, service, 1_000)
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'content-type': 'application/json' },
      })
    }))

    render(<ChessGame />)
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }))
    expect(await screen.findByLabelText('Share link')).toHaveValue('http://localhost:3000/game/abc234?pin=372159')
    fireEvent.click(screen.getByRole('button', { name: 'Take a seat' }))
    expect(await screen.findByText('Waiting for the other player.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'e2 white pawn' })).toBeInTheDocument())
  })
})
