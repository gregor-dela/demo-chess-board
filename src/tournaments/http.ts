import type { TournamentDirector, TournamentError, TournamentResponse } from './director'

const STATUS: Record<TournamentError, number> = {
  bad_request: 400,
  not_found: 404,
  conflict: 409,
  full: 409,
  unavailable: 503,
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
  request: { method?: string; url: string; body?: unknown },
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
    if (typeof body.format !== 'string' || typeof body.timeControl !== 'string') return refused(400, 'bad_request')
    if ('rounds' in body && typeof body.rounds !== 'number') return refused(400, 'bad_request')
    const response = director.create({
      format: body.format,
      timeControl: body.timeControl,
      ...(typeof body.rounds === 'number' ? { rounds: body.rounds } : {}),
    })
    return { status: statusFor(response, true), body: response }
  }

  const id = parts[2] ?? ''
  if (parts.length === 3 && method === 'GET') {
    const response = await director.read({ id, playerId: url.searchParams.get('playerId') ?? '', now })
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

  if (parts.length === 4 && parts[3] === 'start') {
    if (method !== 'POST') return refused(405, 'bad_request')
    const playerId = isObject(request.body) && typeof request.body.playerId === 'string' ? request.body.playerId : ''
    const response = await director.start({ id, now, playerId })
    return { status: statusFor(response, false), body: response }
  }

  return refused(404, 'not_found')
}
