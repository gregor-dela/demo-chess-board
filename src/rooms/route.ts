import { isRoomCode } from './code'
import { isRoomPin } from './pin'

export function parseRoomRoute(href: string): { code: string; pin: string | null } | null {
  let url: URL
  try {
    url = new URL(href, 'http://localhost')
  } catch {
    return null
  }
  const match = url.pathname.match(/^\/game\/([^/]+)$/)
  if (!match || !isRoomCode(match[1] ?? '')) return null
  const pin = url.searchParams.get('pin')
  if (!pin || !isRoomPin(pin)) return { code: match[1] ?? '', pin: null }
  return { code: match[1] ?? '', pin }
}

export function roomShareUrl(origin: string, code: string, pin: string): string {
  const url = new URL(`/game/${code}`, origin)
  url.searchParams.set('pin', pin)
  return url.toString()
}
