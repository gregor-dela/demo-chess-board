import { SPECTATOR_PLAYER_KEY, loadOrCreatePlayerId, loadPlayerId, savePlayerId } from '../playerId'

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

describe('player id', () => {
  it('keeps an existing id and creates one when the seat is empty', () => {
    const storage = memoryStorage()
    expect(loadPlayerId(storage)).toBeNull()
    expect(loadOrCreatePlayerId(storage, () => 'player01')).toBe('player01')
    expect(loadPlayerId(storage)).toBe('player01')
    expect(storage.getItem(SPECTATOR_PLAYER_KEY)).toBe('player01')
    expect(loadOrCreatePlayerId(storage, () => 'otherone')).toBe('player01')
  })

  it('creates an id when no factory is passed', () => {
    const storage = memoryStorage()
    expect(loadOrCreatePlayerId(storage)).toMatch(/^[a-z0-9]{8}$/)
  })

  it('saves a replacement id', () => {
    const storage = memoryStorage()
    savePlayerId(storage, 'savedply')
    expect(loadPlayerId(storage)).toBe('savedply')
  })
})
