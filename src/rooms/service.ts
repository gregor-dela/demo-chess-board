import type { PromotionPiece, Square } from '../types/chess'
import { isRoomCode, randomRoomCode } from './code'
import { hashPin, isRoomPin, randomPin, verifyPin } from './pin'
import { claimSeat, createRoomRecord, seatOf, settleClock, submitMove, toRoomView } from './rules'
import { RoomStore } from './store'
import type { RoomResponse } from './types'

const CODE_ATTEMPTS = 8
const MAX_TIME_CONTROL_MS = 24 * 60 * 60 * 1000
export const CORRESPONDENCE_MOVE_MS = 24 * 60 * 60 * 1000
export const DEFAULT_TIME_CONTROL_MS = 5 * 60 * 1000

export function normalizeTimeControl(value: number | undefined): number | null {
  if (value === undefined) return DEFAULT_TIME_CONTROL_MS
  if (!Number.isInteger(value) || value < 1 || value > MAX_TIME_CONTROL_MS) return null
  return value
}

function isPlayerId(value: string): boolean {
  return value.length >= 1 && value.length <= 64 && !/\s/.test(value)
}

function isPromotion(value: PromotionPiece | undefined): boolean {
  return value === undefined || value === 'queen' || value === 'rook' || value === 'bishop' || value === 'knight'
}

export class RoomService {
  constructor(
    private readonly store: RoomStore,
    private readonly random: { pin?: () => string; code?: () => string } = {},
  ) {}

  async create(input: { now: number; timeControlMs?: number; correspondence?: boolean }): Promise<RoomResponse> {
    const correspondence = input.correspondence === true
    const timeControlMs = correspondence ? CORRESPONDENCE_MOVE_MS : normalizeTimeControl(input.timeControlMs)
    if (timeControlMs === null) return { ok: false, error: 'bad_request' }
    const pin = this.random.pin ? this.random.pin() : randomPin()
    if (!isRoomPin(pin)) return { ok: false, error: 'bad_request' }
    const pinHash = await hashPin(pin)

    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
      const code = this.random.code ? this.random.code() : randomRoomCode()
      if (!isRoomCode(code)) continue
      const created = await this.store.transact(code, (current) => {
        if (current) return { result: null as null }
        const record = createRoomRecord({ code, pinHash, timeControlMs, perMove: correspondence })
        return { record, result: record }
      })
      if (created) {
        return { ok: true, outcome: 'created', pin, view: toRoomView(created, null) }
      }
    }
    return { ok: false, error: 'unavailable' }
  }

  join(input: { code: string; pin: string; playerId: string; now: number }): Promise<RoomResponse> {
    if (!isRoomCode(input.code) || !isRoomPin(input.pin) || !isPlayerId(input.playerId)) {
      return Promise.resolve({ ok: false, error: 'bad_request' })
    }
    return this.store.transact<RoomResponse>(input.code, async (current) => {
      if (!current) return { result: { ok: false, error: 'not_found' } }
      const matches = await verifyPin(input.pin, current.pinHash)
      if (!matches) return { result: { ok: false, error: 'bad_pin' } }
      const claimed = claimSeat(current, input.playerId, input.now)
      if ('error' in claimed) return { result: { ok: false, error: claimed.error } }
      const settled = settleClock(claimed.record, input.now)
      const record = settled.record
      return {
        record: claimed.changed || settled.changed ? record : undefined,
        result: {
          ok: true,
          outcome: settled.changed ? 'timeout' : 'joined',
          view: toRoomView(record, input.playerId),
        },
      }
    })
  }

  read(input: { code: string; playerId: string; now: number }): Promise<RoomResponse> {
    if (!isRoomCode(input.code) || !isPlayerId(input.playerId)) {
      return Promise.resolve({ ok: false, error: 'bad_request' })
    }
    return this.store.transact<RoomResponse>(input.code, (current) => {
      if (!current) return { result: { ok: false, error: 'not_found' } }
      if (!seatOf(current, input.playerId)) return { result: { ok: false, error: 'not_seated' } }
      const settled = settleClock(current, input.now)
      return {
        record: settled.changed ? settled.record : undefined,
        result: {
          ok: true,
          outcome: settled.changed ? 'timeout' : 'unchanged',
          view: toRoomView(settled.record, input.playerId),
        },
      }
    })
  }

  expire(input: { code: string; playerId: string; revision: number; now: number }): Promise<RoomResponse> {
    if (!isRoomCode(input.code) || !isPlayerId(input.playerId)) {
      return Promise.resolve({ ok: false, error: 'bad_request' })
    }
    if (!Number.isInteger(input.revision) || input.revision < 0) {
      return Promise.resolve({ ok: false, error: 'bad_request' })
    }
    return this.store.transact<RoomResponse>(input.code, (current) => {
      if (!current) return { result: { ok: false, error: 'not_found' } }
      if (!seatOf(current, input.playerId)) return { result: { ok: false, error: 'not_seated' } }
      if (input.revision !== current.revision) {
        return {
          result: { ok: true, outcome: 'unchanged', view: toRoomView(current, input.playerId) },
        }
      }
      const settled = settleClock(current, input.now)
      return {
        record: settled.changed ? settled.record : undefined,
        result: {
          ok: true,
          outcome: settled.changed ? 'timeout' : 'unchanged',
          view: toRoomView(settled.record, input.playerId),
        },
      }
    })
  }

  move(input: {
    code: string
    playerId: string
    from: Square
    to: Square
    promotion?: PromotionPiece
    expectedRevision: number
    now: number
  }): Promise<RoomResponse> {
    if (!isRoomCode(input.code) || !isPlayerId(input.playerId) || !isPromotion(input.promotion)) {
      return Promise.resolve({ ok: false, error: 'bad_request' })
    }
    if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 0) {
      return Promise.resolve({ ok: false, error: 'bad_request' })
    }
    return this.store.transact<RoomResponse>(input.code, (current) => {
      if (!current) return { result: { ok: false, error: 'not_found' } }
      const applied = submitMove(current, input, input.now)
      return {
        record: applied.record === current ? undefined : applied.record,
        result: applied.response,
      }
    })
  }
}
