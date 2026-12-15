import { describe, expect, it } from 'vitest'
import { getPieceAtSquare } from '../../utils/board'
import { formatClock } from '../clock'
import { handleRoomHttp } from '../http'
import { RoomService } from '../service'
import { RoomStore } from '../store'
import type { RoomResponse, RoomView } from '../types'

const DAY_MS = 24 * 60 * 60 * 1000
const PIN = '372159'

function serviceFor(code: string) {
  const store = new RoomStore()
  const service = new RoomService(store, {
    pin: () => PIN,
    code: () => code,
  })
  return { store, service }
}

function viewOf(response: RoomResponse): RoomView {
  if (!response.ok) throw new Error(response.error)
  return response.view
}

async function seatedCorrespondence() {
  const ctx = serviceFor('day234')
  const created = await ctx.service.create({ now: 0, correspondence: true })
  const view = viewOf(created)
  await ctx.service.join({ code: view.code, pin: PIN, playerId: 'player-a', now: 0 })
  await ctx.service.join({ code: view.code, pin: PIN, playerId: 'player-b', now: 0 })
  return { ...ctx, code: view.code }
}

describe('correspondence and the server clock', () => {
  it('gives each move one day and does not add time', async () => {
    expect(formatClock(DAY_MS, true)).toBe('1 day')
    expect(formatClock(2 * DAY_MS, true)).toBe('2 days')
    expect(formatClock(DAY_MS - 60_000, true)).toBe('23h 59m')
    expect(formatClock(DAY_MS + 3_600_000, true)).toBe('1d 1h 0m')
    expect(formatClock(DAY_MS)).toBe('1440:00')

    const { service, code } = await seatedCorrespondence()
    const opened = viewOf(await service.read({ code, playerId: 'player-a', now: 0 }))
    expect(opened.clocks).toMatchObject({
      whiteMs: DAY_MS,
      blackMs: DAY_MS,
      turnStartedAt: 0,
      perMove: true,
    })

    const played = viewOf(await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0, now: 1_000,
    }))
    expect(played.currentPlayer).toBe('black')
    expect(played.moves.map((move) => move.notation)).toEqual(['e4'])
    expect(played.clocks.whiteMs).toBe(DAY_MS)
    expect(played.clocks.blackMs).toBe(DAY_MS)
    expect(played.clocks.turnStartedAt).toBe(1_000)
    expect(getPieceAtSquare(played.board, 'e4')?.type).toBe('pawn')
  })

  it('ends the game on a flag with no move, keeps one result, and rejects a late move', async () => {
    const { service, store, code } = await seatedCorrespondence()
    const flagged = viewOf(await service.read({ code, playerId: 'player-b', now: DAY_MS }))
    expect(flagged.status).toBe('black_wins')
    expect(flagged.resultReason).toBe('timeout')
    expect(flagged.moves).toHaveLength(0)
    expect(flagged.clocks.whiteMs).toBe(0)
    expect(flagged.clocks.blackMs).toBe(DAY_MS)
    expect(getPieceAtSquare(flagged.board, 'e2')?.color).toBe('white')

    const other = viewOf(await service.read({ code, playerId: 'player-a', now: DAY_MS + 5_000 }))
    expect(other.revision).toBe(flagged.revision)
    expect(other.status).toBe('black_wins')
    expect(other.resultReason).toBe('timeout')

    const late = viewOf(await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0, now: DAY_MS + 5_000,
    }))
    expect(late.revision).toBe(flagged.revision)
    expect(late.moves).toHaveLength(0)
    expect(getPieceAtSquare(late.board, 'e2')?.color).toBe('white')
    expect(store.get(code)?.revision).toBe(flagged.revision)
  })

  it('ignores a timer from the previous turn and flags the current turn once', async () => {
    const { service, store } = serviceFor('turn23')
    const created = viewOf(await service.create({ now: 0, timeControlMs: 1_000 }))
    const code = created.code
    await service.join({ code, pin: PIN, playerId: 'player-a', now: 0 })
    await service.join({ code, pin: PIN, playerId: 'player-b', now: 0 })
    const moved = viewOf(await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0, now: 0,
    }))
    expect(moved.currentPlayer).toBe('black')
    expect(moved.clocks.blackMs).toBe(1_000)

    const stale = await handleRoomHttp({
      method: 'POST',
      url: `/api/rooms/${code}/clock`,
      body: { playerId: 'player-a', revision: 0 },
    }, service, 5_000)
    expect(stale.status).toBe(200)
    expect(stale.body).toMatchObject({ ok: true, outcome: 'unchanged' })
    expect(store.get(code)?.status).toBe('playing')
    expect(store.get(code)?.revision).toBe(moved.revision)
    expect(store.get(code)?.clocks.blackMs).toBe(1_000)
    expect(getPieceAtSquare(store.get(code)?.game.board ?? [], 'e4')?.type).toBe('pawn')

    const current = await handleRoomHttp({
      method: 'POST',
      url: `/api/rooms/${code}/clock`,
      body: { playerId: 'player-b', revision: moved.revision },
    }, service, 1_000)
    expect(current.status).toBe(200)
    expect(current.body).toMatchObject({
      ok: true,
      outcome: 'timeout',
      view: { status: 'white_wins', resultReason: 'timeout', revision: moved.revision + 1 },
    })
    expect(store.get(code)?.clocks.blackMs).toBe(0)
    expect(store.get(code)?.clocks.whiteMs).toBe(1_000)

    const again = await handleRoomHttp({
      method: 'POST',
      url: `/api/rooms/${code}/clock`,
      body: { playerId: 'player-b', revision: moved.revision },
    }, service, 9_000)
    expect(again.body).toMatchObject({ ok: true, outcome: 'unchanged' })
    expect(store.get(code)?.revision).toBe(moved.revision + 1)
  })

  it('accepts a correspondence room over http and rejects a malformed clock request', async () => {
    const { service } = serviceFor('http24')
    const created = await handleRoomHttp({
      method: 'POST',
      url: '/api/rooms',
      body: { correspondence: true, timeControlMs: 1_000 },
    }, service, 0)
    expect(created.status).toBe(201)
    const view = viewOf(created.body)
    expect(view.clocks.whiteMs).toBe(DAY_MS)
    expect(view.clocks.blackMs).toBe(DAY_MS)
    expect(view.clocks.perMove).toBe(true)

    const badFlag = await handleRoomHttp({
      method: 'POST',
      url: '/api/rooms',
      body: { correspondence: 'yes' },
    }, service, 0)
    expect(badFlag.status).toBe(400)

    const badTime = await handleRoomHttp({
      method: 'POST',
      url: '/api/rooms',
      body: { correspondence: true, timeControlMs: 'fast' },
    }, service, 0)
    expect(badTime.status).toBe(400)

    const badClock = await handleRoomHttp({
      method: 'POST',
      url: `/api/rooms/${view.code}/clock`,
      body: { playerId: 'player-a', revision: '0' },
    }, service, DAY_MS)
    expect(badClock.status).toBe(400)

    const stranger = await handleRoomHttp({
      method: 'POST',
      url: `/api/rooms/${view.code}/clock`,
      body: { playerId: 'player-a', revision: 0 },
    }, service, 0)
    expect(stranger.status).toBe(403)
    expect(stranger.body).toMatchObject({ ok: false, error: 'not_seated' })

    const wrongMethod = await handleRoomHttp({
      method: 'GET',
      url: `/api/rooms/${view.code}/clock`,
    }, service, 0)
    expect(wrongMethod.status).toBe(405)
  })
})
