export const PLAYER_SESSION_KEY = 'chess.player.session'
export const GUEST_DISPLAY_NAME = 'Guest'
export const MAX_DISPLAY_NAME_LENGTH = 32

const LEGACY_USER_ID_KEY = 'user_id'
const PLAYER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export interface DailyPuzzleProgress {
  streak: number
  lastSolvedDate: string | null
}

export interface PlayerIdentity {
  id: string
  displayName: string
  anonymous: true
  rated: false
  dailyPuzzle?: DailyPuzzleProgress
}

export interface PlayerStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function isPlayerId(id: string): boolean {
  return PLAYER_ID_PATTERN.test(id)
}

function normalizeDisplayName(name: string): string | null {
  const normalized = name.trim().replace(/\s+/g, ' ')
  if (normalized.length === 0 || normalized.length > MAX_DISPLAY_NAME_LENGTH) return null
  return normalized
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isUtcDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const utc = new Date(Date.UTC(year, month - 1, day))
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
}

function readDailyPuzzle(value: unknown): DailyPuzzleProgress | undefined {
  if (!isRecord(value)) return undefined
  const { streak, lastSolvedDate } = value
  if (typeof streak !== 'number' || !Number.isInteger(streak) || streak < 0) return undefined
  if (lastSolvedDate === null) {
    return streak === 0 ? { streak: 0, lastSolvedDate: null } : undefined
  }
  if (typeof lastSolvedDate !== 'string' || !isUtcDateKey(lastSolvedDate) || streak === 0) return undefined
  return { streak, lastSolvedDate }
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
    ...(player.dailyPuzzle ? { dailyPuzzle: player.dailyPuzzle } : {}),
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
    const dailyPuzzle = readDailyPuzzle(parsed.dailyPuzzle)
    return {
      id,
      displayName: normalized,
      anonymous: true,
      rated: false,
      ...(dailyPuzzle ? { dailyPuzzle } : {}),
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
    ...(player.dailyPuzzle ? { dailyPuzzle: player.dailyPuzzle } : {}),
  }
}

export function savePlayer(storage: PlayerStorage, player: PlayerIdentity): void {
  storage.setItem(PLAYER_SESSION_KEY, serializePlayer({
    id: player.id,
    displayName: player.displayName,
    anonymous: true,
    rated: false,
    ...(player.dailyPuzzle ? { dailyPuzzle: player.dailyPuzzle } : {}),
  }))
}

export function writeDailyPuzzle(
  storage: PlayerStorage,
  progress: DailyPuzzleProgress,
  createId: () => string
): void {
  const player = loadOrCreatePlayer(storage, createId)
  savePlayer(storage, { ...player, dailyPuzzle: progress })
}
