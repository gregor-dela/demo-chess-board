import { createSpectatorId } from './store'

export const SPECTATOR_PLAYER_KEY = 'spectator-player-id'

export function loadPlayerId(storage: Storage): string | null {
  const value = storage.getItem(SPECTATOR_PLAYER_KEY)
  return value ? value : null
}

export function savePlayerId(storage: Storage, playerId: string): void {
  storage.setItem(SPECTATOR_PLAYER_KEY, playerId)
}

export function loadOrCreatePlayerId(storage: Storage, createId: () => string = createSpectatorId): string {
  const existing = loadPlayerId(storage)
  if (existing) return existing
  const created = createId()
  savePlayerId(storage, created)
  return created
}
