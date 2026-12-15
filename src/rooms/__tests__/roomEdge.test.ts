import { describe, expect, it, vi } from 'vitest'
import { formatClock, sideRemaining } from '../clock'
import { createFetchRoomClient } from '../client'
import { roomErrorMessage } from '../messages'
import { roomPlayerId } from '../playerId'
import { parseRoomRoute, roomShareUrl } from '../route'
import type { RoomErrorCode } from '../types'

describe('room edges', () => {
  it('formats a clock and subtracts time only from the running side', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(1_500)).toBe('0:01')
    expect(formatClock(59_999)).toBe('0:59')
    expect(formatClock(60_000)).toBe('1:00')
    expect(formatClock(-20)).toBe('0:00')
    expect(formatClock(Number.NaN)).toBe('0:00')

    const clocks = { whiteMs: 5_000, blackMs: 4_000, turnStartedAt: 1_000, perMove: false }
    expect(sideRemaining(clocks, 'white', 'white', 2_500)).toBe(3_500)
    expect(sideRemaining(clocks, 'black', 'white', 2_500)).toBe(4_000)
    expect(sideRemaining(clocks, 'white', null, 2_500)).toBe(5_000)
    expect(sideRemaining({ ...clocks, turnStartedAt: null }, 'white', 'white', 2_500)).toBe(5_000)
    expect(sideRemaining(clocks, 'white', 'white', 9_000)).toBe(0)
  })

  it('reads a room link and builds one', () => {
    expect(parseRoomRoute('http://localhost:3000/game/abc234?pin=372159')).toEqual({ code: 'abc234', pin: '372159' })
    expect(parseRoomRoute('http://localhost:3000/game/abc234')).toEqual({ code: 'abc234', pin: null })
    expect(parseRoomRoute('http://localhost:3000/game/abc234?pin=nope')).toEqual({ code: 'abc234', pin: null })
    expect(parseRoomRoute('http://localhost:3000/')).toBeNull()
    expect(parseRoomRoute('http://[')).toBeNull()
    expect(roomShareUrl('http://localhost:3000', 'abc234', '372159')).toBe('http://localhost:3000/game/abc234?pin=372159')
  })

  it('keeps one room player id in storage', () => {
    const saved = new Map<string, string>()
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => { saved.set(key, value) },
    }
    expect(roomPlayerId(storage, () => 'player-1')).toBe('player-1')
    expect(roomPlayerId(storage, () => 'player-2')).toBe('player-1')
    saved.set('chess.room.playerId', 'x'.repeat(65))
    expect(roomPlayerId(storage, () => 'player-3')).toBe('player-3')
  })

  it('names every room error', () => {
    const codes: RoomErrorCode[] = [
      'not_found', 'bad_pin', 'full', 'not_seated', 'not_your_turn', 'illegal',
      'conflict', 'waiting', 'bad_request', 'unavailable', 'offline',
    ]
    const messages = codes.map((code) => roomErrorMessage(code))
    expect(new Set(messages).size).toBe(codes.length)
    expect(messages.every((message) => message.length > 0)).toBe(true)
  })

  it('talks to the room routes through fetch', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).endsWith('/moves')) return new Response('nope', { status: 500 })
      if (String(url).includes('offline')) throw new Error('down')
      return new Response(JSON.stringify({ ok: true, outcome: 'unchanged', view: { code: 'abc234' } }), { status: 200 })
    })
    const client = createFetchRoomClient(fetchImpl as unknown as typeof fetch)
    expect((await client.create({})).ok).toBe(true)
    expect((await client.join({ code: 'abc234', pin: '372159', playerId: 'player-a' })).ok).toBe(true)
    expect((await client.read({ code: 'abc234', playerId: 'player-a' })).ok).toBe(true)
    expect(await client.move({
      code: 'abc234', playerId: 'player-a', from: 'e2', to: 'e4', promotion: 'queen', expectedRevision: 0,
    })).toEqual({ ok: false, error: 'bad_request' })
    expect(await client.read({ code: 'offline', playerId: 'player-a' })).toEqual({ ok: false, error: 'offline' })
  })
})
