import { describe, expect, it } from 'vitest'
import { createAnonymousPlayer, renamePlayer } from '../../utils/playerIdentity'
import { RoomService } from '../../rooms/service'
import { RoomStore } from '../../rooms/store'
import { TournamentDirector, TIME_CONTROL_MS } from '../director'

function guest(index: number, name: string): { playerId: string; displayName: string } {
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

function setup(code: () => string = codes()) {
  const store = new RoomStore()
  const rooms = new RoomService(store, { pin: () => '123456', code })
  let next = 0
  const director = new TournamentDirector(rooms, () => `t${next++}`)
  return { rooms, director }
}

describe('tournament director', () => {
  it('seats two guests in a blitz room and keeps the pin on their pairing', async () => {
    const { rooms, director } = setup()
    const ada = guest(1, '  Ada  ')
    const bea = guest(2, 'Bea')
    const created = director.create({ playerId: guest(90, 'Organizer').playerId, format: 'round_robin', timeControl: 'blitz' })
    expect(created.ok && created.tournament.name).toBe('Open Tournament')
    if (!created.ok) return
    const adaJoined = await director.register({ id: created.tournament.id, ...ada })
    const beaJoined = await director.register({ id: created.tournament.id, ...bea })
    if (!adaJoined.ok || !adaJoined.token || !beaJoined.ok || !beaJoined.token) throw new Error('register')
    if (!created.token) throw new Error('token')
    const started = await director.start({ id: created.tournament.id, now: 1_000, token: created.token })
    expect(started.ok).toBe(true)
    if (!started.ok) return
    expect(started.tournament.rounds).toBe(1)
    expect(started.tournament.pairings).toHaveLength(1)
    const game = started.tournament.pairings[0]
    if (!game) return
    const whiteGuest = game.whiteName === 'Ada' ? ada : bea
    const seated = await rooms.read({ code: game.roomCode, playerId: whiteGuest.playerId, now: 1_000 })
    expect(seated.ok && seated.view.you).toBe('white')
    if (!seated.ok) return
    expect(seated.view.clocks.whiteMs).toBe(TIME_CONTROL_MS.blitz)
    expect(seated.view.clocks.blackMs).toBe(TIME_CONTROL_MS.blitz)
    expect(seated.view.status).toBe('playing')

    const whiteToken = whiteGuest.playerId === ada.playerId ? adaJoined.token : beaJoined.token
    const white = await director.read({ id: created.tournament.id, token: whiteToken, now: 1_000 })
    const outsider = await director.read({
      id: created.tournament.id,
      now: 1_000,
    })
    expect(white.ok && white.tournament.you.pin).toBe('123456')
    expect(white.ok && white.tournament.standings.map((row) => row.displayName)).toContain('Ada')
    expect(outsider.ok && outsider.tournament.you.pin).toBeNull()
    expect(outsider.ok && outsider.tournament.you.registered).toBe(false)
    if (outsider.ok) {
      const published = JSON.stringify(outsider.tournament)
      expect(published).not.toContain(ada.playerId)
      expect(published).not.toContain(bea.playerId)
    }
  })

  it('records a timeout in the live table and closes a two-player round robin', async () => {
    const { director } = setup()
    const created = director.create({ playerId: guest(90, 'Organizer').playerId, format: 'round_robin', timeControl: 'bullet' })
    if (!created.ok || !created.token) throw new Error('create')
    const adaJoined = await director.register({ id: created.tournament.id, ...guest(1, 'Ada') })
    const beaJoined = await director.register({ id: created.tournament.id, ...guest(2, 'Bea') })
    if (!adaJoined.ok || !adaJoined.token || !beaJoined.ok || !beaJoined.token) throw new Error('register')
    const started = await director.start({ id: created.tournament.id, now: 5_000, token: created.token })
    if (!started.ok) throw new Error('start')
    await director.arrive({ id: created.tournament.id, token: adaJoined.token, now: 5_000 })
    await director.arrive({ id: created.tournament.id, token: beaJoined.token, now: 5_000 })
    const game = started.tournament.pairings[0]
    if (!game) throw new Error('pairing')
    const table = await director.read({
      id: created.tournament.id,
      now: 5_000 + TIME_CONTROL_MS.bullet,
    })
    expect(table.ok && table.tournament.status).toBe('done')
    if (!table.ok) return
    const scores = new Map(table.tournament.standings.map((row) => [row.displayName, row.points]))
    expect(scores.get(game.whiteName)).toBe(0)
    expect(scores.get(game.blackName)).toBe(1)
    expect(table.tournament.pairings[0]?.result).toBe('black')
  })

  it('gives the unpaired player a point and opens the next round robin round', async () => {
    const { director } = setup()
    const created = director.create({ playerId: guest(90, 'Organizer').playerId, format: 'round_robin', timeControl: 'rapid' })
    if (!created.ok || !created.token) throw new Error('create')
    const id = created.tournament.id
    const joined = []
    for (const [index, name] of ['Ada', 'Bea', 'Cia'].entries()) {
      const result = await director.register({ id, ...guest(index + 1, name) })
      if (!result.ok || !result.token) throw new Error('register')
      joined.push(result.token)
    }
    const started = await director.start({ id, now: 10, token: created.token })
    if (!started.ok) throw new Error('start')
    for (const token of joined) await director.arrive({ id, token, now: 10 })
    expect(started.tournament.rounds).toBe(3)
    expect(started.tournament.byes).toHaveLength(1)
    const byeName = started.tournament.byes[0]?.displayName
    const bye = started.tournament.standings.find((row) => row.displayName === byeName)
    expect(bye?.points).toBe(1)
    const firstCode = started.tournament.pairings[0]?.roomCode

    const next = await director.read({ id, now: 10 + TIME_CONTROL_MS.rapid })
    expect(next.ok && next.tournament.currentRound).toBe(2)
    if (!next.ok) return
    expect(next.tournament.pairings[0]?.roomCode).not.toBe(firstCode)
    expect(next.tournament.byes[0]?.displayName).not.toBe(byeName)
    expect(next.tournament.standings.reduce((sum, row) => sum + row.points, 0)).toBe(3)
  })

  it('pairs Swiss winners together in the next round', async () => {
    const { director } = setup()
    const created = director.create({ playerId: guest(90, 'Organizer').playerId, format: 'swiss', timeControl: 'blitz', rounds: 2 })
    if (!created.ok || !created.token) throw new Error('create')
    const id = created.tournament.id
    const joined = []
    for (let index = 1; index <= 4; index += 1) {
      const result = await director.register({ id, ...guest(index, `P${index}`) })
      if (!result.ok || !result.token) throw new Error('register')
      joined.push(result.token)
    }
    const started = await director.start({ id, now: 100, token: created.token })
    if (!started.ok) throw new Error('start')
    for (const token of joined) await director.arrive({ id, token, now: 100 })
    const first = started.tournament.pairings.map((game) => [game.whiteName, game.blackName].sort().join(':'))
    const next = await director.read({ id, now: 100 + TIME_CONTROL_MS.blitz })
    expect(next.ok && next.tournament.currentRound).toBe(2)
    if (!next.ok) return
    const second = next.tournament.pairings.map((game) => [game.whiteName, game.blackName].sort().join(':'))
    expect(second).toHaveLength(2)
    for (const pair of second) expect(first).not.toContain(pair)
    for (const game of next.tournament.pairings) {
      const white = next.tournament.standings.find((row) => row.displayName === game.whiteName)
      const black = next.tournament.standings.find((row) => row.displayName === game.blackName)
      expect(white?.points).toBe(black?.points)
    }
  })

  it('rejects a full field, a duplicate guest, a late entry, and a short field', async () => {
    const { director } = setup()
    const created = director.create({ playerId: guest(90, 'Organizer').playerId, format: 'round_robin', timeControl: 'bullet' })
    if (!created.ok || !created.token) throw new Error('create')
    const id = created.tournament.id
    for (let index = 1; index <= 100; index += 1) {
      expect((await director.register({ id, ...guest(index, `P${index}`) })).ok).toBe(true)
    }
    expect(await director.register({ id, ...guest(101, 'Extra') })).toEqual({ ok: false, error: 'full' })
    expect(await director.register({ id, ...guest(1, 'P1') })).toEqual({ ok: false, error: 'conflict' })
    expect(await director.register({ id, playerId: 'nope', displayName: 'Ada' })).toEqual({ ok: false, error: 'bad_request' })
    expect(await director.register({ id, playerId: guest(102, 'Late').playerId, displayName: '   ' })).toEqual({ ok: false, error: 'bad_request' })

    const tiny = director.create({ playerId: guest(90, 'Organizer').playerId, format: 'swiss', timeControl: 'blitz', rounds: 5 })
    if (!tiny.ok || !tiny.token) throw new Error('create')
    expect(await director.start({ id: tiny.tournament.id, now: 1, token: tiny.token })).toEqual({ ok: false, error: 'bad_request' })
    await director.register({ id: tiny.tournament.id, ...guest(1, 'Ada') })
    await director.register({ id: tiny.tournament.id, ...guest(2, 'Bea') })
    expect(await director.start({ id: tiny.tournament.id, now: 1, token: tiny.token })).toEqual({ ok: false, error: 'bad_request' })
    const started = await director.start({ id, now: 1, token: created.token })
    expect(started.ok).toBe(true)
    expect(await director.register({ id, ...guest(103, 'Late') })).toEqual({ ok: false, error: 'conflict' })
    expect(await director.start({ id, now: 2, token: created.token })).toEqual({ ok: false, error: 'conflict' })
  })

  it('rejects unknown tournaments, bad requests, and a room that cannot be created', async () => {
    const { director } = setup(() => '!!!!!!')
    expect(director.create({ playerId: guest(90, 'Organizer').playerId, format: 'knockout', timeControl: 'blitz' })).toEqual({ ok: false, error: 'bad_request' })
    expect(director.create({ playerId: guest(90, 'Organizer').playerId, format: 'swiss', timeControl: 'blitz' })).toEqual({ ok: false, error: 'bad_request' })
    expect(await director.register({ id: 'missing', ...guest(1, 'Ada') })).toEqual({ ok: false, error: 'not_found' })
    expect(await director.start({ id: 'missing', now: 1 })).toEqual({ ok: false, error: 'not_found' })
    expect(await director.read({ id: 'missing', now: 1 })).toEqual({ ok: false, error: 'not_found' })

    const created = director.create({ playerId: guest(90, 'Organizer').playerId, format: 'round_robin', timeControl: 'bullet' })
    if (!created.ok || !created.token) throw new Error('create')
    await director.register({ id: created.tournament.id, ...guest(1, 'Ada') })
    await director.register({ id: created.tournament.id, ...guest(2, 'Bea') })
    expect(await director.start({ id: created.tournament.id, now: 1, token: created.token })).toEqual({ ok: false, error: 'unavailable' })
    const stillOpen = await director.read({ id: created.tournament.id, now: 1 })
    expect(stillOpen.ok && stillOpen.tournament.status).toBe('registration')
    expect(stillOpen.ok && stillOpen.tournament.you.pin).toBeNull()
  })

  it('opens one round when two starts or two reads overlap', async () => {
    const { director } = setup()
    const created = director.create({ playerId: guest(90, 'Organizer').playerId, format: 'round_robin', timeControl: 'bullet' })
    if (!created.ok || !created.token) throw new Error('create')
    const id = created.tournament.id
    const ada = guest(1, 'Ada')
    const bea = guest(2, 'Bea')
    const cia = guest(3, 'Cia')
    const adaJoined = await director.register({ id, ...ada })
    const beaJoined = await director.register({ id, ...bea })
    if (!adaJoined.ok || !adaJoined.token || !beaJoined.ok || !beaJoined.token) throw new Error('register')
    const first = director.start({ id, now: 1_000, token: created.token })
    const second = director.start({ id, now: 1_000, token: created.token })
    const late = director.register({ id, ...cia })
    const [startedFirst, startedSecond] = await Promise.all([first, second])
    const results = [startedFirst, startedSecond]
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok && result.error === 'conflict')).toHaveLength(1)
    const started = results.find((result) => result.ok)
    if (!started || !started.ok) throw new Error('start')
    expect(started.tournament.pairings).toHaveLength(1)
    expect(started.tournament.registered).toBe(2)
    expect(await late).toEqual({ ok: false, error: 'conflict' })

    await director.arrive({ id, token: adaJoined.token, now: 1_000 })
    await director.arrive({ id, token: beaJoined.token, now: 1_000 })
    const [left, right] = await Promise.all([
      director.read({ id, now: 1_000 + TIME_CONTROL_MS.bullet }),
      director.read({ id, now: 1_000 + TIME_CONTROL_MS.bullet }),
    ])
    expect(left.ok && right.ok).toBe(true)
    if (!left.ok || !right.ok) return
    expect(left.tournament.status).toBe('done')
    expect(right.tournament.pairings).toHaveLength(1)
    expect(left.tournament.standings.reduce((sum, row) => sum + row.points, 0)).toBe(1)
  })
})
