import type { GameState, Move } from '../types/chess'
import type { GameSeats } from './attendance'

export interface SpectatorGame {
  id: string
  revision: number
  seats: GameSeats
  state: GameState
}

export interface GameStore {
  read(id: string): SpectatorGame | null
  create(game: SpectatorGame): void
  compareAndSwap(id: string, expectedRevision: number, next: SpectatorGame): SpectatorGame | null
}

export class MemoryGameStore implements GameStore {
  private readonly games = new Map<string, SpectatorGame>()

  read(id: string): SpectatorGame | null {
    const game = this.games.get(id)
    return game ? structuredClone(game) : null
  }

  create(game: SpectatorGame): void {
    if (this.games.has(game.id)) throw new Error('exists')
    this.games.set(game.id, structuredClone(game))
  }

  compareAndSwap(id: string, expectedRevision: number, next: SpectatorGame): SpectatorGame | null {
    const current = this.games.get(id)
    if (!current || current.revision !== expectedRevision) return null
    const saved = structuredClone(next)
    this.games.set(id, saved)
    return structuredClone(saved)
  }
}

export function storageKey(id: string): string {
  return `spectator-game:${id}`
}

function reviveMove(move: Move): Move {
  return { ...move, timestamp: new Date(move.timestamp) }
}

export function reviveSpectatorGame(value: unknown): SpectatorGame | null {
  if (!value || typeof value !== 'object') return null
  const game = value as Partial<SpectatorGame>
  if (typeof game.id !== 'string' || typeof game.revision !== 'number' || !game.state || !game.seats) return null
  const state = game.state
  return {
    id: game.id,
    revision: game.revision,
    seats: {
      white: game.seats.white ?? null,
      black: game.seats.black ?? null,
    },
    state: {
      ...state,
      moveHistory: (state.moveHistory ?? []).map(reviveMove),
      redoHistory: (state.redoHistory ?? []).map(reviveMove),
    },
  }
}

export function createStorageGameStore(storage: Storage): GameStore {
  return {
    read(id) {
      const raw = storage.getItem(storageKey(id))
      if (!raw) return null
      try {
        return reviveSpectatorGame(JSON.parse(raw))
      } catch {
        return null
      }
    },
    create(game) {
      const key = storageKey(game.id)
      if (storage.getItem(key) !== null) throw new Error('exists')
      storage.setItem(key, JSON.stringify(game))
    },
    compareAndSwap(id, expectedRevision, next) {
      const current = this.read(id)
      if (!current || current.revision !== expectedRevision) return null
      storage.setItem(storageKey(id), JSON.stringify(next))
      return this.read(id)
    },
  }
}

export function createSpectatorId(random: () => number = Math.random): string {
  let id = ''
  for (let i = 0; i < 8; i += 1) {
    id += Math.floor(random() * 36).toString(36)
  }
  return id
}
