import type { PromotionPiece, Square } from '../types/chess'
import type { RoomErrorCode, RoomResponse } from './types'

export interface LeaderboardRow {
  id: string
  displayName: string
  rating: number
  rd: number
}

export type LeaderboardResult =
  | { ok: true; players: LeaderboardRow[] }
  | { ok: false; error: RoomErrorCode }

export interface RoomClient {
  create(input: { timeControlMs?: number }): Promise<RoomResponse>
  join(input: {
    code: string
    pin: string
    playerId: string
    anonymous?: boolean
    displayName?: string
  }): Promise<RoomResponse>
  leaderboard(): Promise<LeaderboardResult>
  read(input: { code: string; playerId: string }): Promise<RoomResponse>
  move(input: {
    code: string
    playerId: string
    from: Square
    to: Square
    promotion?: PromotionPiece
    expectedRevision: number
  }): Promise<RoomResponse>
}

function readLeaderboard(payload: unknown): LeaderboardResult {
  if (!payload || typeof payload !== 'object' || !('ok' in payload)) {
    return { ok: false, error: 'bad_request' }
  }
  const body = payload as { ok?: unknown; error?: unknown; players?: unknown }
  if (body.ok !== true) {
    const error = body.error
    return { ok: false, error: typeof error === 'string' ? error as RoomErrorCode : 'bad_request' }
  }
  if (!Array.isArray(body.players)) return { ok: false, error: 'bad_request' }
  const players: LeaderboardRow[] = []
  for (const item of body.players) {
    if (!item || typeof item !== 'object') continue
    const row = item as { id?: unknown; displayName?: unknown; rating?: unknown; rd?: unknown }
    if (typeof row.id !== 'string' || typeof row.displayName !== 'string') continue
    if (typeof row.rating !== 'number' || typeof row.rd !== 'number') continue
    players.push({ id: row.id, displayName: row.displayName, rating: row.rating, rd: row.rd })
  }
  return { ok: true, players }
}

async function readResponse(response: Response): Promise<RoomResponse> {
  try {
    const payload: unknown = await response.json()
    if (!payload || typeof payload !== 'object' || !('ok' in payload) || typeof payload.ok !== 'boolean') {
      return { ok: false, error: 'bad_request' }
    }
    return payload as RoomResponse
  } catch {
    return { ok: false, error: 'bad_request' }
  }
}

export function createFetchRoomClient(fetchImpl?: typeof fetch): RoomClient {
  const send = async (method: string, url: string, body?: unknown): Promise<RoomResponse> => {
    const sendFetch = fetchImpl ?? fetch
    try {
      const response = await sendFetch(url, {
        method,
        headers: body === undefined ? undefined : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      return readResponse(response)
    } catch {
      return { ok: false, error: 'offline' }
    }
  }

  return {
    create: (input) => send('POST', '/api/rooms', input),
    join: (input) => send('POST', `/api/rooms/${encodeURIComponent(input.code)}/join`, {
      pin: input.pin,
      playerId: input.playerId,
      ...(input.anonymous === false ? { anonymous: false } : { anonymous: true }),
      ...(input.displayName ? { displayName: input.displayName } : {}),
    }),
    leaderboard: async () => {
      const sendFetch = fetchImpl ?? fetch
      try {
        const response = await sendFetch('/api/rooms/leaderboard')
        return readLeaderboard(await response.json())
      } catch {
        return { ok: false, error: 'offline' }
      }
    },
    read: (input) => send('GET', `/api/rooms/${encodeURIComponent(input.code)}?${new URLSearchParams({ playerId: input.playerId })}`),
    move: (input) => send('POST', `/api/rooms/${encodeURIComponent(input.code)}/moves`, {
      playerId: input.playerId,
      from: input.from,
      to: input.to,
      expectedRevision: input.expectedRevision,
      ...(input.promotion ? { promotion: input.promotion } : {}),
    }),
  }
}
