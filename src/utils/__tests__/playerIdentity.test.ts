import { describe, expect, it } from 'vitest'
import {
  GUEST_DISPLAY_NAME,
  PLAYER_SESSION_KEY,
  createAnonymousPlayer,
  loadOrCreatePlayer,
  renamePlayer,
  savePlayer,
  type PlayerStorage,
} from '../playerIdentity'

const ID = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'
const OTHER_ID = 'b2c3d4e5-f6a7-4890-b123-456789abcdef'

function session(id: string, displayName: string): string {
  return JSON.stringify({
    id,
    displayName,
    anonymous: true,
    rated: false,
  })
}

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial))
  const sets: string[] = []
  const removes: string[] = []
  const storage: PlayerStorage & {
    items: Map<string, string>
    sets: string[]
    removes: string[]
  } = {
    items,
    sets,
    removes,
    getItem(key) {
      return items.has(key) ? items.get(key)! : null
    },
    setItem(key, value) {
      sets.push(key)
      items.set(key, value)
    },
    removeItem(key) {
      removes.push(key)
      items.delete(key)
    },
  }
  return storage
}

describe('player identity', () => {
  it('creates an unrated anonymous guest', () => {
    expect(createAnonymousPlayer(ID)).toEqual({
      id: ID,
      displayName: GUEST_DISPLAY_NAME,
      anonymous: true,
      rated: false,
    })
    expect(GUEST_DISPLAY_NAME).toBe('Guest')
  })

  it('rejects an id that is not a uuid', () => {
    expect(() => createAnonymousPlayer('user_id')).toThrow(/player id/i)
    expect(() => createAnonymousPlayer('')).toThrow(/player id/i)
  })

  it('stores the first visit as one session and does not write a second id', () => {
    const storage = memoryStorage({ user_id: 'legacy-guest' })

    const player = loadOrCreatePlayer(storage, () => ID)

    expect(player).toEqual({
      id: ID,
      displayName: 'Guest',
      anonymous: true,
      rated: false,
    })
    expect(player.id).not.toBe('legacy-guest')
    expect([...storage.items.keys()]).toEqual([PLAYER_SESSION_KEY])
    expect(PLAYER_SESSION_KEY).not.toBe('user_id')
    expect(storage.getItem('user_id')).toBeNull()
    expect(storage.sets).toEqual([PLAYER_SESSION_KEY])
    expect(JSON.parse(storage.getItem(PLAYER_SESSION_KEY)!)).toEqual({
      id: ID,
      displayName: 'Guest',
      anonymous: true,
      rated: false,
    })
  })

  it('returns the same player on the next visit without creating another id', () => {
    const storage = memoryStorage({
      [PLAYER_SESSION_KEY]: session(ID, 'Ada'),
    })
    const createId = () => {
      throw new Error('createId should not run')
    }

    const player = loadOrCreatePlayer(storage, createId)

    expect(player).toEqual({
      id: ID,
      displayName: 'Ada',
      anonymous: true,
      rated: false,
    })
    expect(storage.sets).toEqual([])
  })

  it('drops a second id stored inside the session and keeps the player id', () => {
    const storage = memoryStorage({
      [PLAYER_SESSION_KEY]: JSON.stringify({
        id: ID,
        displayName: 'Ada',
        anonymous: true,
        rated: false,
        user_id: 'second',
      }),
    })

    const player = loadOrCreatePlayer(storage, () => {
      throw new Error('createId should not run')
    })

    expect(player.id).toBe(ID)
    expect(player.displayName).toBe('Ada')
    expect(JSON.parse(storage.getItem(PLAYER_SESSION_KEY)!)).toEqual({
      id: ID,
      displayName: 'Ada',
      anonymous: true,
      rated: false,
    })
    expect(storage.getItem(PLAYER_SESSION_KEY)).not.toContain('user_id')
  })

  it('normalizes a stored display name without changing the id', () => {
    const storage = memoryStorage({
      [PLAYER_SESSION_KEY]: session(ID, '  Ada   Lovelace  '),
    })

    const player = loadOrCreatePlayer(storage, () => {
      throw new Error('createId should not run')
    })

    expect(player).toEqual({
      id: ID,
      displayName: 'Ada Lovelace',
      anonymous: true,
      rated: false,
    })
    expect(storage.getItem(PLAYER_SESSION_KEY)).toBe(session(ID, 'Ada Lovelace'))
  })

  it('replaces a session that is not an anonymous unrated player', () => {
    const invalid = [
      '{',
      'null',
      '{}',
      JSON.stringify({ user_id: ID, displayName: 'Guest', anonymous: true, rated: false }),
      JSON.stringify({ id: ID, displayName: 'Guest', anonymous: false, rated: false }),
      JSON.stringify({ id: ID, displayName: 'Guest', anonymous: true, rated: true }),
      JSON.stringify({ id: ID, displayName: '', anonymous: true, rated: false }),
      JSON.stringify({ id: 'not-a-uuid', displayName: 'Guest', anonymous: true, rated: false }),
      session(ID, 'a'.repeat(33)),
      '[]',
      '1',
      JSON.stringify({ id: ID, displayName: 1, anonymous: true, rated: false }),
    ]

    for (const raw of invalid) {
      const storage = memoryStorage({ [PLAYER_SESSION_KEY]: raw })
      const player = loadOrCreatePlayer(storage, () => OTHER_ID)
      expect(player.id).toBe(OTHER_ID)
      expect(player.rated).toBe(false)
      expect(player.anonymous).toBe(true)
      expect(storage.getItem(PLAYER_SESSION_KEY)).toBe(session(OTHER_ID, 'Guest'))
    }
  })

  it('does not store a session when the new id is invalid', () => {
    const storage = memoryStorage()

    expect(() => loadOrCreatePlayer(storage, () => 'nope')).toThrow(/player id/i)
    expect(storage.sets).toEqual([])
    expect(storage.getItem(PLAYER_SESSION_KEY)).toBeNull()
  })

  it('renames the same unrated guest and rejects a blank or oversized name', () => {
    const player = createAnonymousPlayer(ID)

    expect(renamePlayer(player, '  Ada   Lovelace  ')).toEqual({
      id: ID,
      displayName: 'Ada Lovelace',
      anonymous: true,
      rated: false,
    })
    expect(renamePlayer(player, 'a'.repeat(32))?.displayName).toHaveLength(32)
    expect(renamePlayer(player, '   ')).toBeNull()
    expect(renamePlayer(player, 'a'.repeat(33))).toBeNull()
    expect(player.displayName).toBe('Guest')
  })

  it('saves a renamed player in the same session key', () => {
    const storage = memoryStorage({ notes: 'leave-me' })
    const renamed = renamePlayer(createAnonymousPlayer(ID), 'Ada')
    expect(renamed).not.toBeNull()

    savePlayer(storage, renamed!)

    expect(storage.sets).toEqual([PLAYER_SESSION_KEY])
    expect(storage.getItem(PLAYER_SESSION_KEY)).toBe(session(ID, 'Ada'))
    expect(storage.getItem('notes')).toBe('leave-me')
    expect(storage.getItem('user_id')).toBeNull()
  })

  it('keeps a solved-day streak on the same guest when the name changes', () => {
    const storage = memoryStorage({
      [PLAYER_SESSION_KEY]: JSON.stringify({
        id: ID,
        displayName: 'Ada',
        anonymous: true,
        rated: false,
        user_id: 'second',
        dailyPuzzle: { streak: 4, lastSolvedDate: '2026-09-22' },
      }),
    })

    const loaded = loadOrCreatePlayer(storage, () => {
      throw new Error('createId should not run')
    })

    expect(loaded.id).toBe(ID)
    expect(loaded.dailyPuzzle).toEqual({ streak: 4, lastSolvedDate: '2026-09-22' })
    expect(storage.getItem(PLAYER_SESSION_KEY)).not.toContain('user_id')

    const renamed = renamePlayer(loaded, 'Bea')
    expect(renamed?.dailyPuzzle).toEqual({ streak: 4, lastSolvedDate: '2026-09-22' })
    savePlayer(storage, renamed!)

    expect(loadOrCreatePlayer(storage, () => {
      throw new Error('createId should not run')
    })).toEqual({
      id: ID,
      displayName: 'Bea',
      anonymous: true,
      rated: false,
      dailyPuzzle: { streak: 4, lastSolvedDate: '2026-09-22' },
    })

    savePlayer(storage, {
      ...loaded,
      dailyPuzzle: { streak: 2, lastSolvedDate: '2026-09-20' },
    })
    expect(loadOrCreatePlayer(storage, () => {
      throw new Error('createId should not run')
    }).dailyPuzzle).toEqual({ streak: 2, lastSolvedDate: '2026-09-20' })
  })

  it('drops a broken streak without replacing the guest', () => {
    const storage = memoryStorage({
      [PLAYER_SESSION_KEY]: JSON.stringify({
        id: ID,
        displayName: 'Ada',
        anonymous: true,
        rated: false,
        dailyPuzzle: { streak: -1, lastSolvedDate: '2026-02-31' },
      }),
    })

    const loaded = loadOrCreatePlayer(storage, () => OTHER_ID)

    expect(loaded).toEqual({
      id: ID,
      displayName: 'Ada',
      anonymous: true,
      rated: false,
    })
    expect(loaded.dailyPuzzle).toBeUndefined()
    expect(storage.getItem(PLAYER_SESSION_KEY)).toBe(session(ID, 'Ada'))
  })
})
