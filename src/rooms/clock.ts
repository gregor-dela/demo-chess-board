import type { PieceColor } from '../types/chess'
import type { RoomClock } from './types'

export function formatClock(ms: number): string {
  const safe = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function sideRemaining(clocks: RoomClock, side: PieceColor, active: PieceColor | null, now: number): number {
  const bank = side === 'white' ? clocks.whiteMs : clocks.blackMs
  if (active !== side || clocks.turnStartedAt === null) return bank
  return Math.max(0, bank - (now - clocks.turnStartedAt))
}
