import { describe, expect, it } from 'vitest'
import { createAnonymousPlayer, renamePlayer } from '../../utils/playerIdentity'
import { RoomService } from '../../rooms/service'
import { RoomStore } from '../../rooms/store'
import { handleTournamentHttp } from '../http'
import { TournamentDirector, TIME_CONTROL_MS } from '../director'
import type { Square } from '../../types/chess'

function guest(index: number, name: string) {
  const id = `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`
  const named = renamePlayer(createAnonymousPlayer(id), name)
  if (!named) throw new Error('fixture')
  return { playerId: named.id, displayName: named.displayName }
}

function codes(): () => string {
  let next = 0
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  return () => {
    let value = next
    next += 1
    let code = ''
    for (let index = 0; index < 6; index += 1) {
      code += alphabet[value % alphabet.length] ?? 'a'
      value = Math.floor(value / alphabet.length)
    }
    return code
  }
}

function setup(maxQueues?: number) {
  const rooms = new RoomService(new RoomStore(), { pin: () => '123456', code: codes() })
  let next = 0
  const director = new TournamentDirector(rooms, () => `t${next++}`, maxQueues === undefined ? {} : { maxQueues })
  return { rooms, director }
}

describe('tournament review fixes', () => {
  it('lets only the creator or an organizer start the event', async () => {
    const { director } = setup()
    const ada = guest(1, 'Ada')
    const bea = guest(2, 'Bea')
    const cia = guest(3, 'Cia')
    const created = director.create({ format: 'round_robin', timeControl: 'bullet', playerId: ada.playerId })
    if (!created.ok || !created.token) throw new Error('create')
    const id = created.tournament.id
    const beaJoined = await director.register({ id, ...bea })
    const ciaJoined = await director.register({ id, ...cia })
    if (!beaJoined.ok || !beaJoined.token || !ciaJoined.ok || !ciaJoined.token) throw new Error('register')

    expect(await director.start({ id, now: 1, token: 'someone-else' })).toEqual({ ok: false, error: 'forbidden' })
    expect(await director.start({ id, now: 1, token: beaJoined.token })).toEqual({ ok: false, error: 'forbidden' })
    expect((await director.authorize({ id, token: created.token, playerId: bea.playerId })).ok).toBe(true)
    const started = await director.start({ id, now: 1, token: beaJoined.token })
    expect(started.ok).toBe(true)
    if (!started.ok) return
    expect(started.tournament.status).toBe('running')
  })

  it('does not return a pin for a guest id in the poll URL', async () => {
    const { director } = setup()
    const ada = guest(1, 'Ada')
    const bea = guest(2, 'Bea')
    const created = director.create({ format: 'round_robin', timeControl: 'bullet', playerId: ada.playerId })
    if (!created.ok || !created.token) throw new Error('create')
    const id = created.tournament.id
    const adaJoined = await director.register({ id, ...ada })
    const beaJoined = await director.register({ id, ...bea })
    if (!adaJoined.ok || !adaJoined.token || !beaJoined.ok || !beaJoined.token) throw new Error('register')
    await director.start({ id, now: 1, token: created.token })

    const polled = await handleTournamentHttp({
      method: 'GET',
      url: `/api/tournaments/${id}?playerId=${encodeURIComponent(ada.playerId)}`,
    }, director, 1)
    expect(polled.status).toBe(200)
    expect(polled.body.ok && polled.body.tournament.you.pin).toBeNull()
    expect(JSON.stringify(polled.body)).not.toContain('123456')

    const owned = await handleTournamentHttp({
      method: 'GET',
      url: `/api/tournaments/${id}?playerId=${encodeURIComponent(bea.playerId)}`,
      headers: { authorization: `Bearer ${adaJoined.token}` },
    }, director, 1)
    const other = await handleTournamentHttp({
      method: 'GET',
      url: `/api/tournaments/${id}`,
      headers: { authorization: `Bearer ${beaJoined.token}` },
    }, director, 1)
    if (!owned.body.ok || !other.body.ok) throw new Error('read')
    expect(owned.body.tournament.you.pin).toBe('123456')
    expect(other.body.tournament.you.pin).toBe('123456')
    expect(owned.body.tournament.you.color).not.toBe(other.body.tournament.you.color)
  })

  it('finishes a Swiss event when the next round has no legal pairing', async () => {
    const { rooms, director } = setup()
    const host = guest(90, 'Organizer')
    const created = director.create({ format: 'swiss', timeControl: 'bullet', rounds: 4, playerId: host.playerId })
    if (!created.ok || !created.token) throw new Error('create')
    const id = created.tournament.id
    const players = []
    for (let index = 1; index <= 6; index += 1) {
      const person = guest(index, `P${index}`)
      const joined = await director.register({ id, ...person })
      if (!joined.ok || !joined.token) throw new Error('register')
      players.push({ ...person, token: joined.token, seed: index - 1 })
    }
    await director.start({ id, now: 1_000, token: created.token })

    let now = 1_000
    let view = (await director.read({ id, now, token: created.token }))
    if (!view.ok) throw new Error('read')
    while (view.tournament.status === 'running' && view.tournament.currentRound < 4) {
      for (const player of players) await director.arrive({ id, token: player.token, now })
      for (const game of view.tournament.pairings) {
        const white = players.find((player) => player.displayName === game.whiteName)
        const black = players.find((player) => player.displayName === game.blackName)
        if (!white || !black) throw new Error('seat')
        if (white.seed < black.seed) {
          await rooms.move({
            code: game.roomCode,
            playerId: white.playerId,
            from: 'e2' as Square,
            to: 'e4' as Square,
            expectedRevision: 0,
            now: now + 1,
          })
        }
      }
      now += TIME_CONTROL_MS.bullet + 10
      view = await director.read({ id, now, token: created.token })
      if (!view.ok) throw new Error('read')
    }

    expect(view.tournament.status).toBe('done')
    expect(view.tournament.currentRound).toBe(3)
    expect(view.tournament.standings).toHaveLength(6)
    expect(view.tournament.standings.reduce((sum, row) => sum + row.points, 0)).toBeGreaterThan(0)
  })

  it('rejects a new queue when the cap is full and drops queues for missing ids', async () => {
    const { director } = setup(1)
    expect(await director.register({ id: 'missing', ...guest(1, 'Ada') })).toEqual({ ok: false, error: 'not_found' })
    const first = director.create({ format: 'round_robin', timeControl: 'bullet', playerId: guest(90, 'Organizer').playerId })
    if (!first.ok) throw new Error('create')
    expect((await director.register({ id: first.tournament.id, ...guest(1, 'Ada') })).ok).toBe(true)
    const second = director.create({ format: 'round_robin', timeControl: 'bullet', playerId: guest(91, 'Other').playerId })
    if (!second.ok) throw new Error('create')
    expect(await director.register({ id: second.tournament.id, ...guest(2, 'Bea') })).toEqual({ ok: false, error: 'unavailable' })
  })

  it('starts the clock only after both players have opened the board', async () => {
    const { rooms, director } = setup()
    const ada = guest(1, 'Ada')
    const bea = guest(2, 'Bea')
    const created = director.create({ format: 'round_robin', timeControl: 'bullet', playerId: ada.playerId })
    if (!created.ok || !created.token) throw new Error('create')
    const id = created.tournament.id
    const adaJoined = await director.register({ id, ...ada })
    const beaJoined = await director.register({ id, ...bea })
    if (!adaJoined.ok || !adaJoined.token || !beaJoined.ok || !beaJoined.token) throw new Error('register')
    const started = await director.start({ id, now: 1_000, token: created.token })
    if (!started.ok) throw new Error('start')
    const game = started.tournament.pairings[0]
    if (!game) throw new Error('pairing')
    const white = game.whiteName === 'Ada' ? ada : bea
    const before = await rooms.read({ code: game.roomCode, playerId: white.playerId, now: 1_000 + TIME_CONTROL_MS.bullet })
    expect(before.ok && before.view.status).toBe('playing')
    expect(before.ok && before.view.clocks.turnStartedAt).toBeNull()

    await director.arrive({ id, token: adaJoined.token, now: 5_000 })
    const one = await rooms.read({ code: game.roomCode, playerId: white.playerId, now: 5_000 + TIME_CONTROL_MS.bullet })
    expect(one.ok && one.view.status).toBe('playing')

    await director.arrive({ id, token: beaJoined.token, now: 8_000 })
    const running = await rooms.read({ code: game.roomCode, playerId: white.playerId, now: 8_000 })
    expect(running.ok && running.view.clocks.turnStartedAt).toBe(8_000)
    const flagged = await rooms.read({ code: game.roomCode, playerId: white.playerId, now: 8_000 + TIME_CONTROL_MS.bullet })
    expect(flagged.ok && flagged.view.status).toBe('black_wins')
  })
})
