import type { PromotionPiece, Square } from '../types/chess'
import type { RoomService } from './service'
import type { RoomErrorCode, RoomResponse } from './types'

const STATUS: Record<RoomErrorCode, number> = {
  bad_request: 400,
  bad_pin: 401,
  not_seated: 403,
  not_your_turn: 403,
  waiting: 403,
  not_found: 404,
  conflict: 409,
  full: 409,
  illegal: 422,
  unavailable: 503,
  offline: 503,
}

function statusFor(response: RoomResponse): number {
  if (!response.ok) return STATUS[response.error]
  return response.outcome === 'created' ? 201 : 200
}

function isObject(body: unknown): body is Record<string, unknown> {
  return typeof body === 'object' && body !== null && !Array.isArray(body)
}

function refused(status: number, error: RoomErrorCode): { status: number; body: RoomResponse } {
  return { status, body: { ok: false, error } }
}

export async function handleRoomHttp(
  request: { method?: string; url: string; body?: unknown },
  service: RoomService,
  now: number = Date.now(),
): Promise<{ status: number; body: RoomResponse }> {
  const method = (request.method ?? 'GET').toUpperCase()
  let url: URL
  try {
    url = new URL(request.url, 'http://localhost')
  } catch {
    return refused(404, 'not_found')
  }

  const parts = url.pathname.split('/').filter(Boolean)
  if (parts[0] !== 'api' || parts[1] !== 'rooms') return refused(404, 'not_found')

  if (parts.length === 2) {
    if (method !== 'POST') return refused(405, 'bad_request')
    if (request.body !== undefined && !isObject(request.body)) return refused(400, 'bad_request')
    const body = isObject(request.body) ? request.body : {}
    if ('correspondence' in body && typeof body.correspondence !== 'boolean') return refused(400, 'bad_request')
    if ('timeControlMs' in body && typeof body.timeControlMs !== 'number') return refused(400, 'bad_request')
    const correspondence = body.correspondence === true
    const response = await service.create({
      now,
      ...(correspondence ? { correspondence: true } : {}),
      ...(typeof body.timeControlMs === 'number' ? { timeControlMs: body.timeControlMs } : {}),
    })
    return { status: statusFor(response), body: response }
  }

  const code = parts[2] ?? ''
  if (parts.length === 3) {
    if (method !== 'GET') return refused(405, 'bad_request')
    const response = await service.read({
      code,
      playerId: url.searchParams.get('playerId') ?? '',
      now,
    })
    return { status: statusFor(response), body: response }
  }

  if (parts.length === 4 && parts[3] === 'clock') {
    if (method !== 'POST') return refused(405, 'bad_request')
    if (!isObject(request.body)) return refused(400, 'bad_request')
    const body = request.body
    if (typeof body.playerId !== 'string' || typeof body.revision !== 'number' || !Number.isInteger(body.revision)) {
      return refused(400, 'bad_request')
    }
    const response = await service.expire({
      code,
      playerId: body.playerId,
      revision: body.revision,
      now,
    })
    return { status: statusFor(response), body: response }
  }

  if (parts.length === 4 && (parts[3] === 'join' || parts[3] === 'moves')) {
    if (method !== 'POST') return refused(405, 'bad_request')
    if (!isObject(request.body)) return refused(400, 'bad_request')
    const body = request.body
    if (parts[3] === 'join') {
      const response = await service.join({
        code,
        pin: typeof body.pin === 'string' ? body.pin : '',
        playerId: typeof body.playerId === 'string' ? body.playerId : '',
        now,
      })
      return { status: statusFor(response), body: response }
    }
    if (typeof body.from !== 'string' || typeof body.to !== 'string' || typeof body.playerId !== 'string' || typeof body.expectedRevision !== 'number') {
      return refused(400, 'bad_request')
    }
    if (body.promotion !== undefined && typeof body.promotion !== 'string') return refused(400, 'bad_request')
    const response = await service.move({
      code,
      playerId: body.playerId,
      from: body.from as Square,
      to: body.to as Square,
      expectedRevision: body.expectedRevision,
      now,
      ...(typeof body.promotion === 'string' ? { promotion: body.promotion as PromotionPiece } : {}),
    })
    return { status: statusFor(response), body: response }
  }

  return refused(404, 'not_found')
}
