import { createWatchedGame, submitMove } from '../moves'
import { createSpectatorId, createStorageGameStore } from '../store'

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => { map.delete(key) },
    setItem: (key, value) => { map.set(key, String(value)) },
  }
}

describe('createStorageGameStore', () => {
  it('round-trips a move and revives timestamps', () => {
    const storage = memoryStorage()
    const store = createStorageGameStore(storage)
    createWatchedGame(store, { id: 'abcd1234', whiteId: 'p1' })
    const result = submitMove(store, {
      gameId: 'abcd1234',
      playerId: 'p1',
      from: 'e2',
      to: 'e4',
      now: 1_700_000_000_000,
    })
    expect(result.ok).toBe(true)

    const reloaded = createStorageGameStore(storage).read('abcd1234')
    expect(reloaded?.revision).toBe(1)
    expect(reloaded?.state.moveHistory[0]?.notation).toBe('e4')
    expect(reloaded?.state.moveHistory[0]?.timestamp).toBeInstanceOf(Date)
    expect(reloaded?.state.moveHistory[0]?.timestamp.getTime()).toBe(1_700_000_000_000)
  })

  it('returns null for a missing game, corrupt JSON, and a conflict', () => {
    const storage = memoryStorage()
    const store = createStorageGameStore(storage)
    expect(store.read('abcd1234')).toBeNull()
    storage.setItem('spectator-game:abcd1234', '{')
    expect(store.read('abcd1234')).toBeNull()
    storage.setItem('spectator-game:abcd1234', '{}')
    expect(store.read('abcd1234')).toBeNull()

    storage.clear()
    createWatchedGame(store, { id: 'abcd1234', whiteId: 'p1' })
    storage.setItem('spectator-game:abcd1234', JSON.stringify({
      ...JSON.parse(storage.getItem('spectator-game:abcd1234') ?? '{}'),
      revision: 4,
    }))
    const conflict = store.compareAndSwap('abcd1234', 0, {
      id: 'abcd1234',
      revision: 1,
      seats: { white: 'p1', black: null },
      state: store.read('abcd1234')!.state,
    })
    expect(conflict).toBeNull()
    expect(store.read('abcd1234')?.revision).toBe(4)
  })

  it('rejects a second record for the same id', () => {
    const store = createStorageGameStore(memoryStorage())
    createWatchedGame(store, { id: 'abcd1234', whiteId: 'p1' })
    expect(() => createWatchedGame(store, { id: 'abcd1234', whiteId: 'p2' })).toThrow(/exists/)
  })
})

describe('createSpectatorId', () => {
  it('builds eight lowercase characters', () => {
    expect(createSpectatorId(() => 0)).toBe('00000000')
    const id = createSpectatorId(() => 0.999)
    expect(id).toMatch(/^[a-z0-9]{8}$/)
    expect(id).not.toBe('00000000')
  })
})
