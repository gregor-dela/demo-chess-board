import { describe, expect, it } from 'vitest'
import { handleRoomHttp } from '../http'
import { RoomService } from '../service'
import { RoomStore } from '../store'
import type { RoomView } from '../types'

const PIN = '372159'

function rooms() {
  const service = new RoomService(new RoomStore(), {
    pin: () => PIN,
    code: () => 'abc234',
  })
  return service
}

async function bodyOf(response: { body: { ok: boolean; view?: RoomView } }): Promise<RoomView> {
  expect(response.body.ok).toBe(true)
  if (!response.body.view) throw new Error('expected a room')
  return response.body.view
}

describe('room http', () => {
  it('creates, joins, plays, and reads a room without returning the pin hash', async () => {
    const service = rooms()
    const created = await handleRoomHttp({ method: 'POST', url: '/api/rooms', body: { timeControlMs: 10_000 } }, service, 0)
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ ok: true, outcome: 'created', pin: PIN })
    const view = await bodyOf(created)
    expect(JSON.stringify(created.body)).not.toContain('pinHash')

    const joined = await handleRoomHttp({
      method: 'POST',
      url: `/api/rooms/${view.code}/join`,
      body: { pin: PIN, playerId: 'player-a' },
    }, service, 0)
    expect(joined.status).toBe(200)
    expect(joined.body).toMatchObject({ ok: true, outcome: 'joined' })

    await handleRoomHttp({
      method: 'POST',
      url: `/api/rooms/${view.code}/join`,
      body: { pin: PIN, playerId: 'player-b' },
    }, service, 0)

    const moved = await handleRoomHttp({
      method: 'POST',
      url: `/api/rooms/${view.code}/moves`,
      body: { playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0 },
    }, service, 100)
    expect(moved.status).toBe(200)
    const after = await bodyOf(moved)
    expect(after.moves.map((move) => move.notation)).toEqual(['e4'])
    expect(after.clocks.whiteMs).toBe(9_900)

    const read = await handleRoomHttp({
      method: 'GET',
      url: `/api/rooms/${view.code}?playerId=player-b`,
    }, service, 100)
    expect(read.status).toBe(200)
    expect(JSON.stringify(read.body)).not.toContain(PIN)
  })

  it('maps refused requests to status codes', async () => {
    const service = rooms()
    await handleRoomHttp({ method: 'POST', url: '/api/rooms', body: {} }, service, 0)

    expect((await handleRoomHttp({ method: 'GET', url: '/api/rooms' }, service, 0)).status).toBe(405)
    expect((await handleRoomHttp({ method: 'GET', url: '/api/rooms/abc234/join' }, service, 0)).status).toBe(405)
    expect((await handleRoomHttp({ method: 'POST', url: '/api/rooms', body: { timeControlMs: 'fast' } }, service, 0)).status).toBe(400)
    expect((await handleRoomHttp({ method: 'POST', url: '/api/rooms/abc234/join', body: { pin: '000000', playerId: 'player-a' } }, service, 0)).status).toBe(401)
    expect((await handleRoomHttp({ method: 'POST', url: '/api/rooms/zzzzzz/join', body: { pin: PIN, playerId: 'player-a' } }, service, 0)).status).toBe(404)
    expect((await handleRoomHttp({ method: 'GET', url: '/api/rooms/abc234?playerId=player-a' }, service, 0)).status).toBe(403)
    expect((await handleRoomHttp({ method: 'POST', url: '/api/rooms/abc234/moves', body: null }, service, 0)).status).toBe(400)
    expect((await handleRoomHttp({ method: 'POST', url: '/api/nowhere', body: {} }, service, 0)).status).toBe(404)

    await handleRoomHttp({ method: 'POST', url: '/api/rooms/abc234/join', body: { pin: PIN, playerId: 'player-a' } }, service, 0)
    await handleRoomHttp({ method: 'POST', url: '/api/rooms/abc234/join', body: { pin: PIN, playerId: 'player-b' } }, service, 0)
    await handleRoomHttp({
      method: 'POST',
      url: '/api/rooms/abc234/moves',
      body: { playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0 },
    }, service, 0)
    const conflict = await handleRoomHttp({
      method: 'POST',
      url: '/api/rooms/abc234/moves',
      body: { playerId: 'player-a', from: 'e2', to: 'e3', expectedRevision: 0 },
    }, service, 0)
    expect(conflict.status).toBe(409)

    const third = await handleRoomHttp({
      method: 'POST',
      url: '/api/rooms/abc234/join',
      body: { pin: PIN, playerId: 'player-c' },
    }, service, 0)
    expect(third.status).toBe(409)

    const early = await handleRoomHttp({
      method: 'POST',
      url: '/api/rooms',
      body: { timeControlMs: 1_000 },
    }, service, 0)
    expect(early.status).toBe(503)
  })

  it('returns the top 10 and does not treat that path as a room code', async () => {
    const service = rooms()
    const created = await handleRoomHttp({ method: 'POST', url: '/api/rooms', body: { timeControlMs: 1_000 } }, service, 0)
    const code = (await bodyOf(created)).code
    await handleRoomHttp({
      method: 'POST',
      url: `/api/rooms/${code}/join`,
      body: { pin: PIN, playerId: 'ada', anonymous: false, displayName: 'Ada' },
    }, service, 0)
    await handleRoomHttp({
      method: 'POST',
      url: `/api/rooms/${code}/join`,
      body: { pin: PIN, playerId: 'bea', anonymous: false, displayName: 'Bea' },
    }, service, 0)
    await handleRoomHttp({
      method: 'GET',
      url: `/api/rooms/${code}?playerId=bea`,
    }, service, 1_000)

    const listed = await handleRoomHttp({ method: 'GET', url: '/api/rooms/leaderboard' }, service, 0)
    expect(listed.status).toBe(200)
    expect(listed.body).toMatchObject({
      ok: true,
      players: [
        expect.objectContaining({ displayName: 'Bea', gamesPlayed: 1 }),
        expect.objectContaining({ displayName: 'Ada', gamesPlayed: 1 }),
      ],
    })
    expect(JSON.stringify(listed.body)).not.toContain('ada')
    expect(JSON.stringify(listed.body)).not.toContain('bea')
    expect((await handleRoomHttp({ method: 'POST', url: '/api/rooms/leaderboard', body: {} }, service, 0)).status).toBe(405)
  })
})
