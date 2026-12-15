const PLAYER_KEY = 'chess.room.playerId'

export function roomPlayerId(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  createId: () => string = () => crypto.randomUUID(),
): string {
  const existing = storage.getItem(PLAYER_KEY)
  if (existing && existing.length <= 64) return existing
  const created = createId()
  storage.setItem(PLAYER_KEY, created)
  return created
}
