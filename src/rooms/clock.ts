import type { PieceColor } from '../types/chess'
import type { RoomClock } from './types'

export function formatClock(ms: number, perMove = false): string {
  const safe = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0
  if (perMove && safe >= 3600) {
    const days = Math.floor(safe / 86400)
    const hours = Math.floor((safe % 86400) / 3600)
    const minutes = Math.floor((safe % 3600) / 60)
    if (days > 0 && hours === 0 && minutes === 0) return days === 1 ? '1 day' : `${days} days`
    if (days > 0) return `${days}d ${hours}h ${minutes}m`
    return `${hours}h ${minutes}m`
  }
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function sideRemaining(clocks: RoomClock, side: PieceColor, active: PieceColor | null, now: number): number {
  const bank = side === 'white' ? clocks.whiteMs : clocks.blackMs
  if (active !== side || clocks.turnStartedAt === null) return bank
  return Math.max(0, bank - (now - clocks.turnStartedAt))
}
