import { describe, expect, it } from 'vitest'
import { position } from '../../test/chessTestUtils'
import { GLICKO_TAU, INITIAL_RD, INITIAL_RATING, updateGlicko2 } from '../../ratings/glicko2'
import { RoomService } from '../service'
import { RoomStore } from '../store'
import type { RoomResponse, RoomView } from '../types'

const PIN = '372159'

function serviceFor(codes: string[], timeControlMs = 1_000) {
  let index = 0
  const store = new RoomStore()
  const service = new RoomService(store, {
    pin: () => PIN,
    code: () => codes[Math.min(index++, codes.length - 1)] ?? 'abc234',
  })
  return { store, service, timeControlMs }
}

async function create(service: RoomService, timeControlMs = 1_000) {
  const created = await service.create({ now: 0, timeControlMs })
  if (!created.ok || created.outcome !== 'created') throw new Error('room was not created')
  return created.view.code
}

function viewOf(response: RoomResponse): RoomView {
  if (!response.ok) throw new Error(response.error)
  return response.view
}

describe('room ratings', () => {
  it('shows 1500 and RD 350 before the first move and does not rate an anonymous game', async () => {
    const { service } = serviceFor(['abc234'])
    const code = await create(service)
    await service.join({
      code, pin: PIN, playerId: 'ada', now: 0, anonymous: false, displayName: 'Ada',
    })
    const started = viewOf(await service.join({
      code, pin: PIN, playerId: 'bea', now: 0, anonymous: false, displayName: 'Bea',
    }))

    expect(started.moves).toHaveLength(0)
    expect(started.whiteRating).toEqual({ rating: INITIAL_RATING, rd: INITIAL_RD })
    expect(started.blackRating).toEqual({ rating: INITIAL_RATING, rd: INITIAL_RD })
    expect(service.leaderboard()).toEqual([])

    const guest = serviceFor(['def567'])
    const guestCode = await create(guest.service)
    await guest.service.join({ code: guestCode, pin: PIN, playerId: 'guest-a', now: 0 })
    await guest.service.join({ code: guestCode, pin: PIN, playerId: 'guest-b', now: 0 })
    const expired = viewOf(await guest.service.read({ code: guestCode, playerId: 'guest-b', now: 1_000 }))
    expect(expired.status).toBe('black_wins')
    expect(expired.resultReason).toBe('timeout')
    expect(guest.service.leaderboard()).toEqual([])
    viewOf(await guest.service.read({ code: guestCode, playerId: 'guest-a', now: 2_000 }))
    expect(guest.service.leaderboard()).toEqual([])
  })

  it('rates a timeout once from the stored ratings and ignores a reconnect', async () => {
    const { service } = serviceFor(['ghjkmn', 'pqrstu'])
    const first = await create(service)
    await service.join({ code: first, pin: PIN, playerId: 'ada', now: 0, anonymous: false, displayName: 'Ada' })
    await service.join({ code: first, pin: PIN, playerId: 'bea', now: 0, anonymous: false, displayName: 'Bea' })
    const playing = viewOf(await service.move({
      code: first, playerId: 'ada', from: 'e2', to: 'e4', expectedRevision: 0, now: 10,
    }))
    expect(playing.moves).toHaveLength(1)
    expect(service.leaderboard()).toEqual([])

    const lost = viewOf(await service.read({ code: first, playerId: 'bea', now: 1_010 }))
    expect(lost.status).toBe('white_wins')
    expect(lost.resultReason).toBe('timeout')
    const once = service.leaderboard()
    expect(once.map((player) => player.displayName)).toEqual(['Ada', 'Bea'])
    expect(once.find((player) => player.id === 'ada')).toMatchObject({ gamesPlayed: 1, won: 1, lost: 0, draw: 0 })
    expect(once.find((player) => player.id === 'bea')).toMatchObject({ gamesPlayed: 1, won: 0, lost: 1, draw: 0 })
    expect(once[0].rating).toBeGreaterThan(once[1].rating)

    await service.join({ code: first, pin: PIN, playerId: 'ada', now: 8_000, anonymous: false, displayName: 'Hacker' })
    expect(service.leaderboard().find((player) => player.id === 'ada')?.displayName).toBe('Ada')

    viewOf(await service.read({ code: first, playerId: 'ada', now: 5_000 }))
    viewOf(await service.join({ code: first, pin: PIN, playerId: 'bea', now: 6_000, anonymous: false, displayName: 'Bea' }))
    const late = await service.move({
      code: first, playerId: 'bea', from: 'e7', to: 'e5', expectedRevision: lost.revision, now: 7_000,
    })
    expect(late.ok).toBe(true)
    expect(service.leaderboard()).toEqual(once)

    const ada = once.find((player) => player.id === 'ada')
    const bea = once.find((player) => player.id === 'bea')
    if (!ada || !bea) throw new Error('missing profile')
    const second = await create(service)
    await service.join({ code: second, pin: PIN, playerId: 'ada', now: 0, anonymous: false, displayName: 'Ada' })
    await service.join({ code: second, pin: PIN, playerId: 'bea', now: 0, anonymous: false, displayName: 'Bea' })
    viewOf(await service.read({ code: second, playerId: 'bea', now: 1_000 }))
    const again = service.leaderboard()
    const adaAgain = again.find((player) => player.id === 'ada')
    const beaAgain = again.find((player) => player.id === 'bea')
    expect(adaAgain?.gamesPlayed).toBe(2)
    expect(beaAgain?.gamesPlayed).toBe(2)
    expect(adaAgain?.rating).toBeCloseTo(updateGlicko2(ada, {
      tau: GLICKO_TAU,
      games: [{ opponent: bea, score: 0 }],
    }).rating, 6)
    expect(beaAgain?.rating).toBeCloseTo(updateGlicko2(bea, {
      tau: GLICKO_TAU,
      games: [{ opponent: ada, score: 1 }],
    }).rating, 6)
  })

  it('rates checkmate and a draw once each', async () => {
    const { service, store } = serviceFor(['vwxyz2', 'n23456'])
    const code = await create(service, 60_000)
    await service.join({ code, pin: PIN, playerId: 'ada', now: 0, anonymous: false, displayName: 'Ada' })
    await service.join({ code, pin: PIN, playerId: 'bea', now: 0, anonymous: false, displayName: 'Bea' })
    const plies = [
      ['ada', 'f2', 'f3'],
      ['bea', 'e7', 'e5'],
      ['ada', 'g2', 'g4'],
      ['bea', 'd8', 'h4'],
    ] as const
    let revision = 0
    for (const [playerId, from, to] of plies) {
      const played = viewOf(await service.move({
        code, playerId, from, to, expectedRevision: revision, now: revision,
      }))
      revision = played.revision
    }
    const mate = viewOf(await service.read({ code, playerId: 'ada', now: 10 }))
    expect(mate.status).toBe('black_wins')
    expect(service.leaderboard().find((player) => player.id === 'bea')).toMatchObject({ won: 1, gamesPlayed: 1 })
    viewOf(await service.read({ code, playerId: 'ada', now: 11 }))
    expect(service.leaderboard().find((player) => player.id === 'bea')?.gamesPlayed).toBe(1)

    const drawCode = await create(service, 60_000)
    await service.join({ code: drawCode, pin: PIN, playerId: 'ada', now: 0, anonymous: false, displayName: 'Ada' })
    await service.join({ code: drawCode, pin: PIN, playerId: 'bea', now: 0, anonymous: false, displayName: 'Bea' })
    await store.transact(drawCode, (current) => {
      if (!current) return { result: false }
      return {
        record: {
          ...current,
          status: 'playing',
          clocks: { ...current.clocks, turnStartedAt: 0 },
          game: position({
            e1: { type: 'king', color: 'white', hasMoved: true },
            e2: { type: 'rook', color: 'black', hasMoved: true },
            e8: { type: 'king', color: 'black', hasMoved: true },
          }),
        },
        result: true,
      }
    })
    const drawn = viewOf(await service.move({
      code: drawCode, playerId: 'ada', from: 'e1', to: 'e2', expectedRevision: 0, now: 5,
    }))
    expect(drawn.status).toBe('draw')
    expect(service.leaderboard().find((player) => player.id === 'ada')).toMatchObject({ draw: 1, gamesPlayed: 2 })
    expect(service.leaderboard().find((player) => player.id === 'bea')).toMatchObject({ draw: 1 })
  })

  it('keeps the leaderboard to the top 10 finishers', async () => {
    const codes = ['abc234', 'def567', 'ghjkmn', 'pqrstu', 'vwxyz2', 'n23456']
    const { service } = serviceFor(codes)
    for (let index = 0; index < 6; index += 1) {
      const code = await create(service)
      const white = `b${index}`
      const black = `a${index}`
      await service.join({ code, pin: PIN, playerId: white, now: 0, anonymous: false, displayName: white })
      await service.join({ code, pin: PIN, playerId: black, now: 0, anonymous: false, displayName: black })
      viewOf(await service.read({ code, playerId: black, now: 1_000 }))
    }
    const ranked = service.leaderboard()
    expect(ranked).toHaveLength(10)
    expect(ranked.map((player) => player.id)).toEqual([
      'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'b0', 'b1', 'b2', 'b3',
    ])
  })
})
