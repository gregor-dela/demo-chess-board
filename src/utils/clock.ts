import type { ChessClock, PieceColor } from '../types/chess'

export type { ChessClock }

export interface ClockPreset {
  id: string
  category: 'Bullet' | 'Blitz' | 'Rapid' | 'Classical'
  initialMs: number
  incrementMs: number
}

export const CLOCK_PRESETS: readonly ClockPreset[] = [
  { id: '1+0', category: 'Bullet', initialMs: 60_000, incrementMs: 0 },
  { id: '2+1', category: 'Bullet', initialMs: 120_000, incrementMs: 1_000 },
  { id: '3+0', category: 'Blitz', initialMs: 180_000, incrementMs: 0 },
  { id: '3+2', category: 'Blitz', initialMs: 180_000, incrementMs: 2_000 },
  { id: '5+0', category: 'Blitz', initialMs: 300_000, incrementMs: 0 },
  { id: '5+3', category: 'Blitz', initialMs: 300_000, incrementMs: 3_000 },
  { id: '10+0', category: 'Rapid', initialMs: 600_000, incrementMs: 0 },
  { id: '10+5', category: 'Rapid', initialMs: 600_000, incrementMs: 5_000 },
  { id: '15+10', category: 'Rapid', initialMs: 900_000, incrementMs: 10_000 },
  { id: '30+0', category: 'Classical', initialMs: 1_800_000, incrementMs: 0 },
]

export const startClock = (initialMs: number, incrementMs: number, now: number): ChessClock => ({
  initialMs,
  whiteMs: initialMs,
  blackMs: initialMs,
  incrementMs,
  deadline: now + initialMs,
})

export const sideMs = (clock: ChessClock, side: PieceColor): number =>
  side === 'white' ? clock.whiteMs : clock.blackMs

export const resumeClock = (clock: ChessClock, side: PieceColor, now: number): ChessClock => ({
  ...clock,
  deadline: now + sideMs(clock, side),
})

export type ClockSettlement =
  | { kind: 'none' }
  | { kind: 'flag'; clock: ChessClock; loser: PieceColor }
  | { kind: 'moved'; clock: ChessClock }

export const settleMove = (clock: ChessClock | null, side: PieceColor, now: number): ClockSettlement => {
  if (!clock || clock.deadline == null) return { kind: 'none' }
  const remaining = clock.deadline - now
  if (remaining <= 0) {
    return {
      kind: 'flag',
      loser: side,
      clock: {
        ...clock,
        whiteMs: side === 'white' ? 0 : clock.whiteMs,
        blackMs: side === 'black' ? 0 : clock.blackMs,
        deadline: null,
      },
    }
  }
  const opponent: PieceColor = side === 'white' ? 'black' : 'white'
  const ownMs = remaining + clock.incrementMs
  return {
    kind: 'moved',
    clock: {
      initialMs: clock.initialMs,
      whiteMs: side === 'white' ? ownMs : clock.whiteMs,
      blackMs: side === 'black' ? ownMs : clock.blackMs,
      incrementMs: clock.incrementMs,
      deadline: now + sideMs(clock, opponent),
    },
  }
}

export const formatClock = (ms: number): string => {
  const clamped = Math.max(0, ms)
  const totalSeconds = Math.ceil(clamped / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}
