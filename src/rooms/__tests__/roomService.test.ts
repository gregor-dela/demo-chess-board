import { describe, expect, it } from 'vitest'
import { getPieceAtSquare } from '../../utils/board'
import { position } from '../../test/chessTestUtils'
import type { PieceColor, Square } from '../../types/chess'
import { hashPin, isRoomPin, verifyPin } from '../pin'
import { isRoomCode } from '../code'
import { outcomeOf } from '../rules'
import { RoomService } from '../service'
import { RoomStore } from '../store'
import type { RoomResponse, RoomView } from '../types'

const PIN = '372159'

function serviceWith(codes: string[], timeControlMs = 60_000) {
  const store = new RoomStore()
  let index = 0
  const service = new RoomService(store, {
    pin: () => PIN,
    code: () => codes[Math.min(index++, codes.length - 1)] ?? 'abc234',
  })
  return { store, service, timeControlMs }
}

async function openRoom(codes = ['abc234'], timeControlMs = 60_000) {
  const ctx = serviceWith(codes, timeControlMs)
  const created = await ctx.service.create({ now: 0, timeControlMs })
  expect(created.ok).toBe(true)
  if (!created.ok || created.outcome !== 'created') throw new Error('room was not created')
  return { ...ctx, created }
}

function viewOf(response: RoomResponse): RoomView {
  if (!response.ok) throw new Error(response.error)
  return response.view
}

describe('play rooms', () => {
  it('creates an empty room and stores the pin as a hash', async () => {
    const { store, created } = await openRoom()

    expect(created.pin).toBe(PIN)
    expect(created.view.seats).toEqual({ white: false, black: false })
    expect(created.view.you).toBeNull()
    expect(created.view.status).toBe('waiting')
    expect(created.view.revision).toBe(0)
    expect(created.view.clocks.turnStartedAt).toBeNull()

    const stored = store.get(created.view.code)
    expect(stored?.whiteId).toBeNull()
    expect(stored?.blackId).toBeNull()
    expect(stored?.pinHash).not.toBe(PIN)
    expect(stored && 'pin' in stored).toBe(false)
    expect(await verifyPin(PIN, stored?.pinHash ?? '')).toBe(true)
    expect(await verifyPin('000000', stored?.pinHash ?? '')).toBe(false)
    expect(await verifyPin(PIN, 'not-a-hash')).toBe(false)
    expect(await verifyPin(PIN, 'abcd.00')).toBe(false)
    expect(await verifyPin(PIN, 'aa.bb.cc')).toBe(false)
    expect(await verifyPin(PIN, 'ZZ.ab')).toBe(false)
    expect(await hashPin(PIN, 'ab'.repeat(16))).toBe(
      `${'ab'.repeat(16)}.6888bb2080e7c6535a286fa6638483a685ad14948449b87c5710792202918e8c`,
    )
    expect(JSON.stringify(created.view)).not.toContain('pinHash')
  })

  it('gives two simultaneous joins different seats and starts the clock once', async () => {
    const { service, store, created } = await openRoom()

    const [first, second] = await Promise.all([
      service.join({ code: created.view.code, pin: PIN, playerId: 'player-a', now: 50 }),
      service.join({ code: created.view.code, pin: PIN, playerId: 'player-b', now: 50 }),
    ])

    expect(first.ok && second.ok).toBe(true)
    if (!first.ok || !second.ok) return
    expect(new Set([first.view.you, second.view.you])).toEqual(new Set(['white', 'black']))
    const stored = store.get(created.view.code)
    expect(stored?.status).toBe('playing')
    expect(stored?.clocks.turnStartedAt).toBe(50)
    expect(new Set([stored?.whiteId, stored?.blackId])).toEqual(new Set(['player-a', 'player-b']))
  })

  it('keeps the same seat when a player joins again and leaves the other seat empty', async () => {
    const { service, store, created } = await openRoom()
    const first = viewOf(await service.join({ code: created.view.code, pin: PIN, playerId: 'player-a', now: 10 }))
    const again = viewOf(await service.join({ code: created.view.code, pin: PIN, playerId: 'player-a', now: 20 }))

    expect(first.you).toBe('white')
    expect(again.you).toBe('white')
    expect(again.seats).toEqual({ white: true, black: false })
    expect(store.get(created.view.code)?.status).toBe('waiting')
    expect(store.get(created.view.code)?.clocks.turnStartedAt).toBeNull()
  })

  it('rejects a wrong pin, a third player, and a missing room without taking a seat', async () => {
    const { service, store, created } = await openRoom()
    const wrong = await service.join({ code: created.view.code, pin: '111111', playerId: 'player-a', now: 0 })
    expect(wrong).toMatchObject({ ok: false, error: 'bad_pin' })
    expect(store.get(created.view.code)?.whiteId).toBeNull()

    await service.join({ code: created.view.code, pin: PIN, playerId: 'player-a', now: 0 })
    await service.join({ code: created.view.code, pin: PIN, playerId: 'player-b', now: 0 })
    const third = await service.join({ code: created.view.code, pin: PIN, playerId: 'player-c', now: 0 })
    expect(third).toMatchObject({ ok: false, error: 'full' })
    expect(third.ok || third.view).toBeFalsy()
    expect(new Set([store.get(created.view.code)?.whiteId, store.get(created.view.code)?.blackId])).toEqual(new Set(['player-a', 'player-b']))

    const missing = await service.join({ code: 'zzzzzz', pin: PIN, playerId: 'player-a', now: 0 })
    expect(missing).toMatchObject({ ok: false, error: 'not_found' })
  })

  it('plays one revision at a time and does not apply the same move twice', async () => {
    const { service, created } = await openRoom(['abc234'], 10_000)
    const code = created.view.code
    await service.join({ code, pin: PIN, playerId: 'player-a', now: 0 })
    await service.join({ code, pin: PIN, playerId: 'player-b', now: 0 })

    const played = viewOf(await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0, now: 1_000,
    }))
    expect(played.revision).toBe(1)
    expect(played.moves.map((move) => move.notation)).toEqual(['e4'])
    expect(played.currentPlayer).toBe('black')
    expect(played.clocks.whiteMs).toBe(9_000)
    expect(played.clocks.blackMs).toBe(10_000)
    expect(played.clocks.turnStartedAt).toBe(1_000)
    expect(getPieceAtSquare(played.board, 'e4')?.type).toBe('pawn')

    const replay = await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0, now: 4_000,
    })
    expect(replay).toMatchObject({ ok: true, outcome: 'duplicate' })
    if (!replay.ok) return
    expect(replay.view.revision).toBe(1)
    expect(replay.view.moves).toHaveLength(1)
    expect(replay.view.clocks.whiteMs).toBe(9_000)
  })

  it('accepts one of two simultaneous first moves and conflicts the other', async () => {
    const { service, store, created } = await openRoom()
    const code = created.view.code
    await service.join({ code, pin: PIN, playerId: 'player-a', now: 0 })
    await service.join({ code, pin: PIN, playerId: 'player-b', now: 0 })

    const [left, right] = await Promise.all([
      service.move({ code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0, now: 10 }),
      service.move({ code, playerId: 'player-a', from: 'e2', to: 'e3', expectedRevision: 0, now: 10 }),
    ])
    const accepted = [left, right].filter((result) => result.ok)
    const rejected = [left, right].filter((result) => !result.ok)
    expect(accepted).toHaveLength(1)
    expect(rejected).toEqual([expect.objectContaining({ ok: false, error: 'conflict' })])
    expect(store.get(code)?.revision).toBe(1)
    expect(store.get(code)?.game.moveHistory).toHaveLength(1)
  })

  it('checks seat, turn, legality, and waiting status before writing', async () => {
    const { service, store, created } = await openRoom()
    const code = created.view.code
    await service.join({ code, pin: PIN, playerId: 'player-a', now: 0 })

    const waiting = await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0, now: 10,
    })
    expect(waiting).toMatchObject({ ok: false, error: 'waiting' })

    await service.join({ code, pin: PIN, playerId: 'player-b', now: 0 })
    const stranger = await service.move({
      code, playerId: 'player-c', from: 'e2', to: 'e4', expectedRevision: 0, now: 10,
    })
    expect(stranger).toMatchObject({ ok: false, error: 'not_seated' })
    expect(stranger.ok || stranger.view).toBeFalsy()

    const black = await service.move({
      code, playerId: 'player-b', from: 'e7', to: 'e5', expectedRevision: 0, now: 10,
    })
    expect(black).toMatchObject({ ok: false, error: 'not_your_turn' })

    const illegal = await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e5', expectedRevision: 0, now: 10,
    })
    expect(illegal).toMatchObject({ ok: false, error: 'illegal' })
    const decorated = await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e4', promotion: 'queen', expectedRevision: 0, now: 10,
    })
    expect(decorated).toMatchObject({ ok: false, error: 'illegal' })
    const stale = await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 3, now: 10,
    })
    expect(stale).toMatchObject({ ok: false, error: 'conflict' })
    expect(store.get(code)?.revision).toBe(0)
  })

  it('records one timeout when the flag falls and shows it to a reconnect and a late move', async () => {
    const { service, store, created } = await openRoom(['abc234'], 1_000)
    const code = created.view.code
    await service.join({ code, pin: PIN, playerId: 'player-a', now: 0 })
    await service.join({ code, pin: PIN, playerId: 'player-b', now: 0 })

    const expired = viewOf(await service.read({ code, playerId: 'player-b', now: 1_000 }))
    expect(expired.status).toBe('black_wins')
    expect(expired.resultReason).toBe('timeout')
    expect(expired.revision).toBe(1)
    expect(expired.moves).toHaveLength(0)
    expect(getPieceAtSquare(expired.board, 'e2')?.color).toBe('white')

    const again = viewOf(await service.read({ code, playerId: 'player-a', now: 5_000 }))
    expect(again.revision).toBe(1)
    expect(store.get(code)?.revision).toBe(1)

    const late = viewOf(await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0, now: 5_000,
    }))
    expect(late.status).toBe('black_wins')
    expect(late.resultReason).toBe('timeout')
    expect(late.revision).toBe(1)
    expect(getPieceAtSquare(late.board, 'e2')?.color).toBe('white')
    expect(store.get(code)?.revision).toBe(1)

    const reconnect = viewOf(await service.join({ code, pin: PIN, playerId: 'player-a', now: 6_000 }))
    expect(reconnect.status).toBe('black_wins')
    expect(reconnect.you).toBe('white')
    expect(store.get(code)?.revision).toBe(1)
  })

  it('records a loss for black when black runs out of time', async () => {
    const { service, created } = await openRoom(['darkab'], 1_000)
    const code = created.view.code
    await service.join({ code, pin: PIN, playerId: 'player-a', now: 0 })
    await service.join({ code, pin: PIN, playerId: 'player-b', now: 0 })
    await service.move({ code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0, now: 0 })
    const expired = viewOf(await service.read({ code, playerId: 'player-b', now: 1_000 }))
    expect(expired.status).toBe('white_wins')
    expect(expired.resultReason).toBe('timeout')
    expect(expired.clocks.blackMs).toBe(0)
    expect(expired.clocks.whiteMs).toBe(1_000)
    expect(expired.moves).toHaveLength(1)
  })

  it('loses on time when the move arrives at the deadline and keeps a move made before it', async () => {
    const { service, created } = await openRoom(['abc234'], 1_000)
    const code = created.view.code
    await service.join({ code, pin: PIN, playerId: 'player-a', now: 0 })
    await service.join({ code, pin: PIN, playerId: 'player-b', now: 0 })

    const inTime = viewOf(await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0, now: 999,
    }))
    expect(inTime.revision).toBe(1)
    expect(inTime.clocks.whiteMs).toBe(1)
    expect(getPieceAtSquare(inTime.board, 'e4')?.type).toBe('pawn')

    const { service: deadline, created: second } = await openRoom(['deadab'], 1_000)
    const lateCode = second.view.code
    await deadline.join({ code: lateCode, pin: PIN, playerId: 'player-a', now: 0 })
    await deadline.join({ code: lateCode, pin: PIN, playerId: 'player-b', now: 0 })
    const lost = viewOf(await deadline.move({
      code: lateCode, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: 0, now: 1_000,
    }))
    expect(lost.status).toBe('black_wins')
    expect(lost.resultReason).toBe('timeout')
    expect(lost.moves).toHaveLength(0)
  })

  it('ends a checkmate and a captured-king draw without accepting another move', async () => {
    const { service, created } = await openRoom(['abc234'], 60_000)
    const code = created.view.code
    await service.join({ code, pin: PIN, playerId: 'player-a', now: 0 })
    await service.join({ code, pin: PIN, playerId: 'player-b', now: 0 })
    const plies: Array<[string, Square, Square]> = [
      ['player-a', 'f2', 'f3'],
      ['player-b', 'e7', 'e5'],
      ['player-a', 'g2', 'g4'],
      ['player-b', 'd8', 'h4'],
    ]
    let revision = 0
    for (const [playerId, from, to] of plies) {
      const played = viewOf(await service.move({ code, playerId, from, to, expectedRevision: revision, now: revision }))
      revision = played.revision
    }
    const mate = viewOf(await service.read({ code, playerId: 'player-a', now: 10 }))
    expect(mate.status).toBe('black_wins')
    expect(mate.resultReason).toBe('checkmate')
    const afterMate = await service.move({
      code, playerId: 'player-a', from: 'e2', to: 'e4', expectedRevision: mate.revision, now: 11,
    })
    expect(afterMate.ok).toBe(true)
    if (afterMate.ok) expect(afterMate.view.revision).toBe(mate.revision)

    const draw = await serviceWith(['drawab'], 60_000)
    const drawRoom = viewOf(await draw.service.create({ now: 0, timeControlMs: 60_000 }))
    await draw.store.transact(drawRoom.code, (current) => {
      if (!current) return { result: false }
      return {
        record: {
          ...current,
          whiteId: 'player-a',
          blackId: 'player-b',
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
    const captured = viewOf(await draw.service.move({
      code: drawRoom.code, playerId: 'player-a', from: 'e1', to: 'e2', expectedRevision: 0, now: 5,
    }))
    expect(captured.status).toBe('draw')
    expect(captured.resultReason).toBe('draw')
    expect(captured.clocks.turnStartedAt).toBeNull()
  })

  it('requires a promotion piece only when a pawn reaches the last rank', async () => {
    const { service, store, created } = await openRoom()
    await store.transact(created.view.code, (current) => {
      if (!current) return { result: false }
      return {
        record: {
          ...current,
          whiteId: 'player-a',
          blackId: 'player-b',
          status: 'playing',
          clocks: { ...current.clocks, turnStartedAt: 0 },
          game: position({
            e7: { type: 'pawn', color: 'white', hasMoved: true },
            a1: { type: 'king', color: 'white', hasMoved: true },
            h8: { type: 'king', color: 'black', hasMoved: true },
          }),
        },
        result: true,
      }
    })
    const missing = await service.move({
      code: created.view.code, playerId: 'player-a', from: 'e7', to: 'e8', expectedRevision: 0, now: 10,
    })
    expect(missing).toMatchObject({ ok: false, error: 'illegal' })
    const knight = viewOf(await service.move({
      code: created.view.code,
      playerId: 'player-a',
      from: 'e7',
      to: 'e8',
      promotion: 'knight',
      expectedRevision: 0,
      now: 10,
    }))
    expect(getPieceAtSquare(knight.board, 'e8')).toMatchObject({ type: 'knight', color: 'white' })
    expect(knight.revision).toBe(1)
  })

  it('rejects bad input and retries a colliding room code', async () => {
    const { service } = serviceWith(['takenx', 'takenx', 'freshc'])
    await service.create({ now: 0 })
    const second = viewOf(await service.create({ now: 0 }))
    expect(second.code).toBe('freshc')

    const stuck = serviceWith(['takenx'])
    await stuck.service.create({ now: 0 })
    const unavailable = await stuck.service.create({ now: 0 })
    expect(unavailable).toMatchObject({ ok: false, error: 'unavailable' })

    const invalid = await service.create({ now: 0, timeControlMs: 0 })
    expect(invalid).toMatchObject({ ok: false, error: 'bad_request' })
    const badJoin = await service.join({ code: 'NOPE', pin: '12', playerId: '', now: 0 })
    expect(badJoin).toMatchObject({ ok: false, error: 'bad_request' })

    const blankCode = serviceWith(['!!!!!!'])
    expect(await blankCode.service.create({ now: 0 })).toMatchObject({ ok: false, error: 'unavailable' })
    const badPin = new RoomService(new RoomStore(), { pin: () => 'abcdef', code: () => 'abc234' })
    expect(await badPin.create({ now: 0 })).toMatchObject({ ok: false, error: 'bad_request' })

    const generated = await new RoomService(new RoomStore()).create({ now: 0 })
    expect(generated.ok).toBe(true)
    if (generated.ok && generated.outcome === 'created') {
      expect(isRoomPin(generated.pin)).toBe(true)
      expect(isRoomCode(generated.view.code)).toBe(true)
    }
  })

  it('does not show the board to a player who has not taken a seat', async () => {
    const { service, created } = await openRoom()
    const hidden = await service.read({ code: created.view.code, playerId: 'player-a', now: 0 })
    expect(hidden).toEqual({ ok: false, error: 'not_seated' })
    const missing = await service.read({ code: 'no-room', playerId: 'player-a', now: 0 })
    expect(missing).toMatchObject({ ok: false, error: 'bad_request' })
  })

  it('maps finished games and timeouts onto a room result', () => {
    const game = (status: 'active' | 'check' | 'checkmate' | 'stalemate' | 'draw', currentPlayer: PieceColor) =>
      ({ gameStatus: status, currentPlayer }) as never

    expect(outcomeOf(game('checkmate', 'white'), null)).toEqual({ status: 'black_wins', reason: 'checkmate' })
    expect(outcomeOf(game('checkmate', 'black'), null)).toEqual({ status: 'white_wins', reason: 'checkmate' })
    expect(outcomeOf(game('stalemate', 'white'), null)).toEqual({ status: 'draw', reason: 'stalemate' })
    expect(outcomeOf(game('draw', 'black'), null)).toEqual({ status: 'draw', reason: 'draw' })
    expect(outcomeOf(game('active', 'white'), null)).toEqual({ status: 'playing', reason: null })
    expect(outcomeOf(game('check', 'black'), null)).toEqual({ status: 'playing', reason: null })
    expect(outcomeOf(game('active', 'white'), 'white')).toEqual({ status: 'black_wins', reason: 'timeout' })
    expect(outcomeOf(game('active', 'black'), 'black')).toEqual({ status: 'white_wins', reason: 'timeout' })
  })
})
