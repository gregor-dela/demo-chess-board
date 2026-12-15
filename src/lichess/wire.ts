const tokenBrand = Symbol('LichessToken')
export type LichessToken = string & { readonly [tokenBrand]: 'LichessToken' }

export function isLichessToken(value: string): value is LichessToken {
  return value.length > 0 && !/\s/.test(value)
}

export interface LichessFetchInit {
  method?: string
  headers?: Record<string, string>
  body?: string
  signal?: AbortSignal
  redirect?: 'manual'
}

export interface LichessResponse {
  ok: boolean
  status: number
  body: ReadableStream<Uint8Array> | null
  text(): Promise<string>
}

export interface LichessFetch {
  (url: string, init?: LichessFetchInit): Promise<LichessResponse>
}

export class WireStatus extends Error {
  readonly status: number
  constructor(status: number) {
    super(String(status))
    this.name = 'WireStatus'
    this.status = status
  }
}

export function isWireStatus(error: unknown): error is WireStatus {
  return error instanceof WireStatus
}

export type LichessEvent =
  | {
      type: 'challenge'
      id: string
      speed: string
      variant: string
      challengerId: string
      destId: string | null
    }
  | {
      type: 'game'
      gameId: string
      color: 'white' | 'black'
      speed: string
      variant: string
    }
  | {
      type: 'position'
      moves: string
      wtime: number
      btime: number
      status: string
      initialFen: string | null
      whiteId: string | null
      blackId: string | null
    }
  | { type: 'other' }

export interface LichessWire {
  events(signal: AbortSignal): AsyncIterable<LichessEvent>
  game(gameId: string, signal: AbortSignal): AsyncIterable<LichessEvent>
  accept(challengeId: string): Promise<void>
  decline(challengeId: string, reason: 'timeControl' | 'variant' | 'later'): Promise<void>
  move(gameId: string, uci: string): Promise<{ roundTripMs: number }>
}

export function connectLichess(options: {
  token: LichessToken
  fetch: LichessFetch
  now: () => number
  baseUrl: string
}): LichessWire {
  const auth = {
    Authorization: `Bearer ${options.token}`,
    Accept: 'application/x-ndjson',
    'User-Agent': 'demo-chess-board',
  }

  const stream = (url: string, signal: AbortSignal): AsyncIterable<LichessEvent> => ({
    async *[Symbol.asyncIterator]() {
      const response = await send(options, url, { method: 'GET', headers: auth, signal })
      assertOk(response.status)
      for await (const value of readNdjson(response.body)) yield parseEvent(value)
    },
  })

  return {
    events(signal) {
      return stream(`${options.baseUrl}/api/stream/event`, signal)
    },
    game(gameId, signal) {
      return stream(`${options.baseUrl}/api/bot/game/stream/${encodeURIComponent(gameId)}`, signal)
    },
    async accept(challengeId) {
      const response = await send(options, `${options.baseUrl}/api/challenge/${encodeURIComponent(challengeId)}/accept`, {
        method: 'POST',
        headers: auth,
      })
      assertOk(response.status)
    },
    async decline(challengeId, reason) {
      const response = await send(options, `${options.baseUrl}/api/challenge/${encodeURIComponent(challengeId)}/decline`, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `reason=${reason}`,
      })
      if (response.status === 401 || response.status === 403) throw new WireStatus(response.status)
    },
    async move(gameId, uci) {
      const response = await send(options, `${options.baseUrl}/api/bot/game/${encodeURIComponent(gameId)}/move/${encodeURIComponent(uci)}`, {
        method: 'POST',
        headers: auth,
      })
      assertOk(response.status)
      return { roundTripMs: response.roundTripMs }
    },
  }
}

function assertOk(status: number): void {
  if (status < 200 || status >= 300) throw new WireStatus(status)
}

async function send(
  options: { fetch: LichessFetch; now: () => number },
  url: string,
  init: LichessFetchInit,
): Promise<LichessResponse & { roundTripMs: number }> {
  const started = options.now()
  const response = await options.fetch(url, { ...init, redirect: 'manual' })
  return { ...response, roundTripMs: Math.max(0, options.now() - started) }
}

async function* readNdjson(body: ReadableStream<Uint8Array> | null): AsyncGenerator<unknown> {
  if (!body) return
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      buffer += decoder.decode(chunk.value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) yield* parseLine(line)
    }
    buffer += decoder.decode()
    yield* parseLine(buffer)
  } finally {
    reader.releaseLock()
  }
}

function* parseLine(line: string): Generator<unknown> {
  const trimmed = line.trim()
  if (!trimmed) return
  try {
    const parsed: unknown = JSON.parse(trimmed)
    yield parsed
  } catch {
    return
  }
}

function parseEvent(value: unknown): LichessEvent {
  if (!isRecord(value) || typeof value.type !== 'string') return { type: 'other' }
  if (value.type === 'challenge') return parseChallenge(value.challenge)
  if (value.type === 'gameStart') return parseGameStart(value.game)
  if (value.type === 'gameFull') return parseFull(value)
  if (value.type === 'gameState') return parseState(value, null, null, null)
  return { type: 'other' }
}

function parseChallenge(value: unknown): LichessEvent {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id.length === 0) return { type: 'other' }
  return {
    type: 'challenge',
    id: value.id,
    speed: typeof value.speed === 'string' ? value.speed : '',
    variant: recordString(value.variant, 'key') ?? '',
    challengerId: recordString(value.challenger, 'id') ?? '',
    destId: recordString(value.destUser, 'id'),
  }
}

function parseGameStart(value: unknown): LichessEvent {
  if (!isRecord(value) || typeof value.gameId !== 'string' || value.gameId.length === 0) return { type: 'other' }
  if (value.color !== 'white' && value.color !== 'black') return { type: 'other' }
  return {
    type: 'game',
    gameId: value.gameId,
    color: value.color,
    speed: typeof value.speed === 'string' ? value.speed : '',
    variant: recordString(value.variant, 'key') ?? '',
  }
}

function parseFull(value: Record<string, unknown>): LichessEvent {
  const state = value.state
  if (!isRecord(state)) return { type: 'other' }
  return parseState(
    state,
    typeof value.initialFen === 'string' ? value.initialFen : null,
    recordString(value.white, 'id'),
    recordString(value.black, 'id'),
  )
}

function parseState(
  value: Record<string, unknown>,
  initialFen: string | null,
  whiteId: string | null,
  blackId: string | null,
): LichessEvent {
  return {
    type: 'position',
    moves: typeof value.moves === 'string' ? value.moves : '',
    wtime: finiteNumber(value.wtime),
    btime: finiteNumber(value.btime),
    status: typeof value.status === 'string' ? value.status : '',
    initialFen,
    whiteId,
    blackId,
  }
}

function recordString(value: unknown, key: string): string | null {
  if (!isRecord(value)) return null
  const field = value[key]
  return typeof field === 'string' && field.length > 0 ? field : null
}

function finiteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
