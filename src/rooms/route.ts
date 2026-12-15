import { isGameId } from './archive'
import { isRoomCode } from './code'
import { isRoomPin } from './pin'

export function decodePathPart(value: string): string | null {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

export type AppPage =
  | { page: 'play' }
  | { page: 'games' }
  | { page: 'replay'; id: string }

export function parseAppPage(href: string): AppPage {
  let url: URL
  try {
    url = new URL(href, 'http://localhost')
  } catch {
    return { page: 'play' }
  }
  if (url.pathname === '/games') return { page: 'games' }
  const match = url.pathname.match(/^\/game\/([^/]+)$/)
  if (!match) return { page: 'play' }
  const id = decodePathPart(match[1] ?? '')
  if (!id || !isGameId(id)) return { page: 'play' }
  return { page: 'replay', id }
}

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
