import type { TournamentDirector, TournamentError, TournamentResponse } from './director'

const STATUS: Record<TournamentError, number> = {
  bad_request: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  full: 409,
  unavailable: 503,
}

function bearer(headers: Record<string, string | string[] | undefined> | undefined): string {
  const value = headers?.authorization ?? headers?.Authorization
  const raw = Array.isArray(value) ? value[0] : value
  if (!raw) return ''
  const match = /^Bearer\s+(\S+)$/i.exec(raw.trim())
  return match?.[1] ?? ''
}

function isObject(body: unknown): body is Record<string, unknown> {
  return typeof body === 'object' && body !== null && !Array.isArray(body)
}

function refused(status: number, error: TournamentError): { status: number; body: TournamentResponse } {
  return { status, body: { ok: false, error } }
}

function statusFor(response: TournamentResponse, created: boolean): number {
  if (!response.ok) return STATUS[response.error]
  return created ? 201 : 200
}

export async function handleTournamentHttp(
  request: { method?: string; url: string; body?: unknown; headers?: Record<string, string | string[] | undefined> },
  director: TournamentDirector,
  now: number = Date.now(),
): Promise<{ status: number; body: TournamentResponse }> {
  const method = (request.method ?? 'GET').toUpperCase()
  let url: URL
  try {
    url = new URL(request.url, 'http://localhost')
  } catch {
    return refused(404, 'not_found')
  }
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts[0] !== 'api' || parts[1] !== 'tournaments') return refused(404, 'not_found')

  if (parts.length === 2) {
    if (method !== 'POST') return refused(405, 'bad_request')
    if (request.body !== undefined && !isObject(request.body)) return refused(400, 'bad_request')
    const body = isObject(request.body) ? request.body : {}
    if (typeof body.format !== 'string' || typeof body.timeControl !== 'string' || typeof body.playerId !== 'string') {
      return refused(400, 'bad_request')
    }
    if ('rounds' in body && typeof body.rounds !== 'number') return refused(400, 'bad_request')
    const response = director.create({
      format: body.format,
      timeControl: body.timeControl,
      playerId: body.playerId,
      ...(typeof body.rounds === 'number' ? { rounds: body.rounds } : {}),
    })
    return { status: statusFor(response, true), body: response }
  }

  const id = parts[2] ?? ''
  if (parts.length === 3 && method === 'GET') {
    const response = await director.read({ id, now, token: bearer(request.headers) })
    return { status: statusFor(response, false), body: response }
  }

  if (parts.length === 4 && parts[3] === 'register') {
    if (method !== 'POST') return refused(405, 'bad_request')
    if (!isObject(request.body)) return refused(400, 'bad_request')
    if (typeof request.body.playerId !== 'string' || typeof request.body.displayName !== 'string') {
      return refused(400, 'bad_request')
    }
    const response = await director.register({
      id,
      playerId: request.body.playerId,
      displayName: request.body.displayName,
    })
    return { status: statusFor(response, false), body: response }
  }

  if (parts.length === 4 && (parts[3] === 'start' || parts[3] === 'arrive' || parts[3] === 'organizers')) {
    if (method !== 'POST') return refused(405, 'bad_request')
    const token = bearer(request.headers)
    if (parts[3] === 'start') {
      const response = await director.start({ id, now, token })
      return { status: statusFor(response, false), body: response }
    }
    if (parts[3] === 'arrive') {
      const response = await director.arrive({ id, token, now })
      return { status: statusFor(response, false), body: response }
    }
    if (!isObject(request.body) || typeof request.body.playerId !== 'string') return refused(400, 'bad_request')
    const response = await director.authorize({ id, token, playerId: request.body.playerId })
    return { status: statusFor(response, false), body: response }
  }

  return refused(404, 'not_found')
}
