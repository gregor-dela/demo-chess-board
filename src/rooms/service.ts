import type { PromotionPiece, Square } from '../types/chess'
import { toArchivedGame } from './archive'
import { isRoomCode, randomRoomCode } from './code'
import { isGameId } from './gameId'
import { hashPin, isRoomPin, randomPin, verifyPin } from './pin'
import { claimSeat, createRoomRecord, seatOf, settleClock, submitMove, toRoomView } from './rules'
import { RoomStore } from './store'
import type { ArchivedGame, GameListResponse, GameReadResponse, RoomRecord, RoomResponse, SharedGame } from './types'

const CODE_ATTEMPTS = 8
const MAX_TIME_CONTROL_MS = 24 * 60 * 60 * 1000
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

const LATEST_GAMES = 10

function sharedGame(game: ArchivedGame): SharedGame {
  return {
    id: game.id,
    result: game.result,
    pgnText: game.pgnText,
    fenStart: game.fenStart,
    createdAt: game.createdAt,
    moves: game.moves,
  }
}

export class RoomService {
  constructor(
    private readonly store: RoomStore,
    private readonly random: { pin?: () => string; code?: () => string; gameId?: () => string } = {},
  ) {}

  private nextGameId(): string {
    return this.random.gameId?.() ?? crypto.randomUUID()
  }

  private withArchive(code: string, now: number, record: RoomRecord | undefined, result: RoomResponse) {
    if (!record || this.store.gameForRoom(code)) {
      return record ? { record, result } : { result }
    }
    const game = toArchivedGame(record, now, () => this.nextGameId())
    return game ? { record, game, result } : { record, result }
  }

  listGames(playerId: string): GameListResponse {
    if (!isPlayerId(playerId)) return { ok: false, error: 'bad_request' }
    return { ok: true, games: this.store.listGames(playerId, LATEST_GAMES).map(sharedGame) }
  }

  readGame(id: string): GameReadResponse {
    const stored = isGameId(id) ? this.store.getGame(id) : undefined
    if (!stored) return { ok: false, error: 'not_found' }
    return { ok: true, game: sharedGame(stored) }
  }

  async create(input: { now: number; timeControlMs?: number }): Promise<RoomResponse> {
    const timeControlMs = normalizeTimeControl(input.timeControlMs)
    if (timeControlMs === null) return { ok: false, error: 'bad_request' }
    const pin = this.random.pin ? this.random.pin() : randomPin()
    if (!isRoomPin(pin)) return { ok: false, error: 'bad_request' }
    const pinHash = await hashPin(pin)

    for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
      const code = this.random.code ? this.random.code() : randomRoomCode()
      if (!isRoomCode(code)) continue
      const created = await this.store.transact(code, (current) => {
        if (current) return { result: null as null }
        const record = createRoomRecord({ code, pinHash, timeControlMs })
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
      return this.withArchive(
        input.code,
        input.now,
        claimed.changed || settled.changed ? record : undefined,
        {
          ok: true,
          outcome: settled.changed ? 'timeout' : 'joined',
          view: toRoomView(record, input.playerId),
        },
      )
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
      return this.withArchive(
        input.code,
        input.now,
        settled.changed ? settled.record : undefined,
        {
          ok: true,
          outcome: settled.changed ? 'timeout' : 'unchanged',
          view: toRoomView(settled.record, input.playerId),
        },
      )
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
      return this.withArchive(
        input.code,
        input.now,
        applied.record === current ? undefined : applied.record,
        applied.response,
      )
    })
  }
}
