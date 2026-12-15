import { describe, expect, it } from 'vitest'
import { createAnonymousPlayer, renamePlayer } from '../../utils/playerIdentity'
import { RoomService } from '../../rooms/service'
import { RoomStore } from '../../rooms/store'
import { TournamentDirector } from '../director'
import { handleTournamentHttp } from '../http'

function guest(index: number, name: string) {
  const id = `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`
  const named = renamePlayer(createAnonymousPlayer(id), name)
  if (!named) throw new Error('fixture')
  return { playerId: named.id, displayName: named.displayName }
}

function director() {
  let next = 0
  const rooms = new RoomService(new RoomStore(), { pin: () => '123456', code: () => 'abc234' })
  return new TournamentDirector(rooms, () => `t${next++}`)
}

describe('tournament http', () => {
  it('creates an open tournament, registers a guest, and reads the table', async () => {
    const service = director()
    const ada = guest(1, 'Ada')
    const created = await handleTournamentHttp({
      method: 'POST',
      url: '/api/tournaments',
      body: { format: 'round_robin', timeControl: 'bullet', playerId: ada.playerId },
    }, service, 1_000)
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({
      ok: true,
      tournament: { name: 'Open Tournament', status: 'registration', capacity: 100, timeControl: 'bullet' },
    })
    if (!created.body.ok) return
    const id = created.body.tournament.id

    const registered = await handleTournamentHttp({
      method: 'POST',
      url: `/api/tournaments/${id}/register`,
      body: ada,
    }, service, 1_000)
    expect(registered.status).toBe(200)
    expect(registered.body).toMatchObject({ ok: true, tournament: { registered: 1, you: { registered: true } } })

    const table = await handleTournamentHttp({
      method: 'GET',
      url: `/api/tournaments/${id}?playerId=${ada.playerId}`,
    }, service, 1_000)
    expect(table.status).toBe(200)
    expect(table.body).toMatchObject({ ok: true, tournament: { standings: [{ displayName: 'Ada', points: 0 }] } })
  })

  it('rejects a missing tournament, a bad method, and a request with no guest', async () => {
    const service = director()
    expect(await handleTournamentHttp({ method: 'GET', url: '/api/tournaments/missing?playerId=00000000-0000-4000-8000-000000000001' }, service, 1)).toEqual({
      status: 404,
      body: { ok: false, error: 'not_found' },
    })
    expect(await handleTournamentHttp({ method: 'GET', url: '/api/tournaments' }, service, 1)).toEqual({
      status: 405,
      body: { ok: false, error: 'bad_request' },
    })
    expect(await handleTournamentHttp({ method: 'POST', url: '/api/tournaments', body: { format: 'swiss', timeControl: 'blitz' } }, service, 1)).toEqual({
      status: 400,
      body: { ok: false, error: 'bad_request' },
    })
    expect(await handleTournamentHttp({ method: 'POST', url: '/api/tournaments/t0/register', body: null }, service, 1)).toEqual({
      status: 400,
      body: { ok: false, error: 'bad_request' },
    })
    expect(await handleTournamentHttp({ method: 'POST', url: '/api/tournaments/t0/start' }, service, 1)).toEqual({
      status: 404,
      body: { ok: false, error: 'not_found' },
    })
    expect(await handleTournamentHttp({ method: 'GET', url: '/api/nope' }, service, 1)).toEqual({
      status: 404,
      body: { ok: false, error: 'not_found' },
    })
  })
})
