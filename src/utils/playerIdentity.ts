export const PLAYER_SESSION_KEY = 'chess.player.session'
export const GUEST_DISPLAY_NAME = 'Guest'
export const MAX_DISPLAY_NAME_LENGTH = 32

const LEGACY_USER_ID_KEY = 'user_id'
const PLAYER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export interface PlayerIdentity {
  id: string
  displayName: string
  anonymous: true
  rated: false
}

export interface PlayerStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function isPlayerId(id: string): boolean {
  return PLAYER_ID_PATTERN.test(id)
}

export function normalizeDisplayName(name: string): string | null {
  const normalized = name.trim().replace(/\s+/g, ' ')
  if (normalized.length === 0 || normalized.length > MAX_DISPLAY_NAME_LENGTH) return null
  return normalized
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function createAnonymousPlayer(id: string): PlayerIdentity {
  if (!isPlayerId(id)) throw new Error('Invalid player id')
  return {
    id,
    displayName: GUEST_DISPLAY_NAME,
    anonymous: true,
    rated: false,
  }
}

function serializePlayer(player: PlayerIdentity): string {
  return JSON.stringify({
    id: player.id,
    displayName: player.displayName,
    anonymous: true,
    rated: false,
  })
}

function readPlayerSession(raw: string | null): PlayerIdentity | null {
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return null
    const { id, displayName, anonymous, rated } = parsed
    if (typeof id !== 'string' || !isPlayerId(id)) return null
    if (anonymous !== true || rated !== false) return null
    if (typeof displayName !== 'string') return null
    const normalized = normalizeDisplayName(displayName)
    if (!normalized) return null
    return {
      id,
      displayName: normalized,
      anonymous: true,
      rated: false,
    }
  } catch {
    return null
  }
}

export function loadOrCreatePlayer(
  storage: PlayerStorage,
  createId: () => string
): PlayerIdentity {
  if (storage.getItem(LEGACY_USER_ID_KEY) !== null) {
    storage.removeItem(LEGACY_USER_ID_KEY)
  }

  const raw = storage.getItem(PLAYER_SESSION_KEY)
  const existing = readPlayerSession(raw)
  if (existing) {
    const canonical = serializePlayer(existing)
    if (raw !== canonical) storage.setItem(PLAYER_SESSION_KEY, canonical)
    return existing
  }

  const created = createAnonymousPlayer(createId())
  storage.setItem(PLAYER_SESSION_KEY, serializePlayer(created))
  return created
}

export function renamePlayer(player: PlayerIdentity, displayName: string): PlayerIdentity | null {
  const normalized = normalizeDisplayName(displayName)
  if (!normalized) return null
  return {
    id: player.id,
    displayName: normalized,
    anonymous: true,
    rated: false,
  }
}

export function savePlayer(storage: PlayerStorage, player: PlayerIdentity): void {
  storage.setItem(PLAYER_SESSION_KEY, serializePlayer(player))
}
