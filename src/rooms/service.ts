import { GLICKO_TAU, newProfile, rankedPlayers, rateMatch, type PlayerProfile } from '../ratings/glicko2'
import type { PromotionPiece, Square } from '../types/chess'
import { normalizeDisplayName } from '../utils/playerIdentity'
import { isRoomCode, randomRoomCode } from './code'
import { hashPin, isRoomPin, randomPin, verifyPin } from './pin'
import { claimSeat, createRoomRecord, seatOf, settleClock, submitMove, toRoomView } from './rules'
import { RoomStore } from './store'
import type { RoomRecord, RoomResponse, RoomStatus, SeatRating } from './types'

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

function seatName(value: string | undefined): string {
  return normalizeDisplayName(value ?? '') ?? 'Player'
}

function isFinished(status: RoomStatus): boolean {
  return status === 'white_wins' || status === 'black_wins' || status === 'draw'
}

function rememberPlayer(
  profiles: ReadonlyMap<string, PlayerProfile>,
  playerId: string,
  displayName: string,
): PlayerProfile {
  const existing = profiles.get(playerId)
  if (!existing) return newProfile(playerId, displayName)
  return existing.displayName === displayName ? existing : { ...existing, displayName }
}

function rateRecord(
  record: RoomRecord,
  profiles: ReadonlyMap<string, PlayerProfile>,
): { record: RoomRecord; profiles?: PlayerProfile[] } {
  if (!isFinished(record.status) || record.ratingApplied) return { record }
  if (record.whiteAnonymous || record.blackAnonymous || !record.whiteId || !record.blackId) {
    return { record: { ...record, ratingApplied: true } }
  }
  const white = profiles.get(record.whiteId)
  const black = profiles.get(record.blackId)
  if (!white || !black) return { record }
  const score = record.status === 'draw' ? 'draw' : record.status === 'white_wins' ? 'white' : 'black'
  const rated = rateMatch(white, black, score, GLICKO_TAU)
  return { record: { ...record, ratingApplied: true }, profiles: [rated.white, rated.black] }
}

function seatRatings(
  record: RoomRecord,
  profiles: ReadonlyMap<string, PlayerProfile>,
): { white: SeatRating | null; black: SeatRating | null } {
  const ratingFor = (playerId: string | null, anonymous: boolean): SeatRating | null => {
    if (anonymous || !playerId) return null
    const profile = profiles.get(playerId)
    return profile ? { rating: profile.rating, rd: profile.rd } : null
  }
  return {
    white: ratingFor(record.whiteId, record.whiteAnonymous),
    black: ratingFor(record.blackId, record.blackAnonymous),
  }
}

function applyRatings(
  record: RoomRecord,
  profiles: ReadonlyMap<string, PlayerProfile>,
): { record: RoomRecord; profiles?: PlayerProfile[]; ratings: { white: SeatRating | null; black: SeatRating | null } } {
  const rated = rateRecord(record, profiles)
  const local = new Map(profiles)
  if (rated.profiles) {
    for (const profile of rated.profiles) local.set(profile.id, profile)
  }
  return { record: rated.record, profiles: rated.profiles, ratings: seatRatings(rated.record, local) }
}

function writtenProfiles(
  previous: ReadonlyMap<string, PlayerProfile>,
  rated: PlayerProfile[] | undefined,
  ensured?: PlayerProfile,
): PlayerProfile[] | undefined {
  const writes = new Map<string, PlayerProfile>()
  if (ensured && ensured !== previous.get(ensured.id)) writes.set(ensured.id, ensured)
  if (rated) {
    for (const profile of rated) writes.set(profile.id, profile)
  }
  return writes.size > 0 ? [...writes.values()] : undefined
}

export class RoomService {
  constructor(
    private readonly store: RoomStore,
    private readonly random: { pin?: () => string; code?: () => string } = {},
  ) {}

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

  leaderboard(): PlayerProfile[] {
    return rankedPlayers(this.store.listProfiles(), 10)
  }

  join(input: {
    code: string
    pin: string
    playerId: string
    now: number
    anonymous?: boolean
    displayName?: string
  }): Promise<RoomResponse> {
    if (!isRoomCode(input.code) || !isRoomPin(input.pin) || !isPlayerId(input.playerId)) {
      return Promise.resolve({ ok: false, error: 'bad_request' })
    }
    const anonymous = input.anonymous !== false
    const displayName = seatName(input.displayName)
    return this.store.transact<RoomResponse>(input.code, async (current, profiles) => {
      if (!current) return { result: { ok: false, error: 'not_found' } }
      const matches = await verifyPin(input.pin, current.pinHash)
      if (!matches) return { result: { ok: false, error: 'bad_pin' } }
      const claimed = claimSeat(current, input.playerId, input.now, { anonymous })
      if ('error' in claimed) return { result: { ok: false, error: claimed.error } }
      const local = new Map(profiles)
      const ensured = anonymous ? undefined : rememberPlayer(local, input.playerId, displayName)
      if (ensured) local.set(input.playerId, ensured)
      const settled = settleClock(claimed.record, input.now)
      const rated = applyRatings(settled.record, local)
      return {
        record: claimed.changed || settled.changed || rated.record !== settled.record ? rated.record : undefined,
        profiles: writtenProfiles(profiles, rated.profiles, ensured),
        result: {
          ok: true,
          outcome: settled.changed ? 'timeout' : 'joined',
          view: toRoomView(rated.record, input.playerId, rated.ratings),
        },
      }
    })
  }

  read(input: { code: string; playerId: string; now: number }): Promise<RoomResponse> {
    if (!isRoomCode(input.code) || !isPlayerId(input.playerId)) {
      return Promise.resolve({ ok: false, error: 'bad_request' })
    }
    return this.store.transact<RoomResponse>(input.code, (current, profiles) => {
      if (!current) return { result: { ok: false, error: 'not_found' } }
      if (!seatOf(current, input.playerId)) return { result: { ok: false, error: 'not_seated' } }
      const settled = settleClock(current, input.now)
      const rated = applyRatings(settled.record, profiles)
      return {
        record: settled.changed || rated.record !== settled.record ? rated.record : undefined,
        profiles: rated.profiles,
        result: {
          ok: true,
          outcome: settled.changed ? 'timeout' : 'unchanged',
          view: toRoomView(rated.record, input.playerId, rated.ratings),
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
    return this.store.transact<RoomResponse>(input.code, (current, profiles) => {
      if (!current) return { result: { ok: false, error: 'not_found' } }
      const applied = submitMove(current, input, input.now)
      const rated = applyRatings(applied.record, profiles)
      const saved = rated.record === current ? undefined : rated.record
      const prior = applied.response.view
      if (!prior) return { record: saved, profiles: rated.profiles, result: applied.response }
      return {
        record: saved,
        profiles: rated.profiles,
        result: {
          ...applied.response,
          view: {
            ...prior,
            whiteRating: rated.ratings.white,
            blackRating: rated.ratings.black,
          },
        },
      }
    })
  }
}
