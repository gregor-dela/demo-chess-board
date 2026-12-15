import type { PromotionPiece, Square } from '../types/chess'
import type { GameListResponse, GameReadResponse, RoomResponse } from './types'

export interface RoomClient {
  create(input: { timeControlMs?: number }): Promise<RoomResponse>
  join(input: { code: string; pin: string; playerId: string }): Promise<RoomResponse>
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
    }),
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

export interface GameClient {
  list(playerId: string): Promise<GameListResponse>
  read(id: string): Promise<GameReadResponse>
}

function refused(): { ok: false; error: 'bad_request' } {
  return { ok: false, error: 'bad_request' }
}

export function createFetchGameClient(fetchImpl?: typeof fetch): GameClient {
  const send = async (url: string): Promise<unknown> => {
    const sendFetch = fetchImpl ?? fetch
    try {
      const response = await sendFetch(url)
      return await response.json()
    } catch {
      return refused()
    }
  }

  const readPayload = (payload: unknown): payload is { ok: boolean } =>
    !!payload && typeof payload === 'object' && 'ok' in payload && typeof payload.ok === 'boolean'

  return {
    list: async (playerId) => {
      const payload = await send(`/api/games?${new URLSearchParams({ playerId })}`)
      return readPayload(payload) ? payload as GameListResponse : refused()
    },
    read: async (id) => {
      const payload = await send(`/api/games/${encodeURIComponent(id)}`)
      return readPayload(payload) ? payload as GameReadResponse : refused()
    },
  }
}
