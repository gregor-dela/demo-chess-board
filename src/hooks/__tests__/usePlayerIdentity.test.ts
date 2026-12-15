import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { usePlayerIdentity } from '../usePlayerIdentity'
import { PLAYER_SESSION_KEY, loadOrCreatePlayer, writeDailyPuzzle, type PlayerStorage } from '../../utils/playerIdentity'

const ID = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'

function memoryStorage(initial: Record<string, string> = {}): PlayerStorage {
  const items = new Map(Object.entries(initial))
  return {
    getItem(key) {
      return items.has(key) ? items.get(key)! : null
    },
    setItem(key, value) {
      items.set(key, value)
    },
    removeItem(key) {
      items.delete(key)
    },
  }
}

describe('usePlayerIdentity', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('loads the stored guest', () => {
    const storage = memoryStorage({
      [PLAYER_SESSION_KEY]: JSON.stringify({
        id: ID,
        displayName: 'Ada',
        anonymous: true,
        rated: false,
      }),
    })

    const { result } = renderHook(() => usePlayerIdentity(storage))

    expect(result.current.player).toEqual({
      id: ID,
      displayName: 'Ada',
      anonymous: true,
      rated: false,
    })
  })

  it('creates one unrated guest in localStorage when no storage is passed', () => {
    const { result } = renderHook(() => usePlayerIdentity())

    expect(result.current.player.displayName).toBe('Guest')
    expect(result.current.player.anonymous).toBe(true)
    expect(result.current.player.rated).toBe(false)
    expect(localStorage.getItem('user_id')).toBeNull()
    expect(localStorage.getItem(PLAYER_SESSION_KEY)).toContain(result.current.player.id)

    const { result: again } = renderHook(() => usePlayerIdentity())
    expect(again.current.player.id).toBe(result.current.player.id)
  })

  it('saves a new display name and keeps the previous name when the input is blank', () => {
    const storage = memoryStorage()
    const { result } = renderHook(() => usePlayerIdentity(storage))
    const id = result.current.player.id

    let accepted = false
    act(() => {
      accepted = result.current.updateDisplayName('  Ada  ')
    })

    expect(accepted).toBe(true)
    expect(result.current.player).toEqual({
      id,
      displayName: 'Ada',
      anonymous: true,
      rated: false,
    })
    expect(storage.getItem(PLAYER_SESSION_KEY)).toContain('"displayName":"Ada"')

    act(() => {
      accepted = result.current.updateDisplayName('   ')
    })

    expect(accepted).toBe(false)
    expect(result.current.player.displayName).toBe('Ada')
    expect(result.current.player.id).toBe(id)
    expect(result.current.player.rated).toBe(false)
  })

  it('keeps a streak saved after the name card was loaded', () => {
    const storage = memoryStorage()
    const { result } = renderHook(() => usePlayerIdentity(storage))

    writeDailyPuzzle(storage, { streak: 4, lastSolvedDate: '2026-09-22' }, () => {
      throw new Error('createId should not run')
    })

    let accepted = false
    act(() => {
      accepted = result.current.updateDisplayName('Bea')
    })

    expect(accepted).toBe(true)
    expect(result.current.player.displayName).toBe('Bea')
    expect(loadOrCreatePlayer(storage, () => {
      throw new Error('createId should not run')
    }).dailyPuzzle).toEqual({ streak: 4, lastSolvedDate: '2026-09-22' })
  })
})
