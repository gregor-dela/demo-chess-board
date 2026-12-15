import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import WatchEntry from '../WatchEntry'
import { MemoryGameStore } from '../../spectators/store'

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

describe('WatchEntry', () => {
  it('creates a watched game and opens it for the seated player', async () => {
    const user = userEvent.setup()
    const store = new MemoryGameStore()
    const storage = memoryStorage()
    const onOpen = vi.fn()
    const ids = ['player01', 'gameid01']
    let index = 0
    render(
      <WatchEntry
        store={store}
        playerStorage={storage}
        createId={() => ids[index++] ?? 'zzzzzzzz'}
        onOpen={onOpen}
      />
    )
    await user.click(screen.getByRole('button', { name: 'Watch this game' }))
    expect(onOpen).toHaveBeenCalledWith('gameid01')
    expect(store.read('gameid01')?.seats.white).toBe('player01')
    expect(storage.getItem('spectator-player-id')).toBe('player01')
  })

  it('stores the game in the browser when no store is injected', async () => {
    const user = userEvent.setup()
    localStorage.clear()
    sessionStorage.clear()
    const onOpen = vi.fn()
    render(<WatchEntry onOpen={onOpen} />)
    await user.click(screen.getByRole('button', { name: 'Watch this game' }))
    const gameId = onOpen.mock.calls[0]?.[0] as string
    expect(gameId).toMatch(/^[a-z0-9]{8}$/)
    expect(localStorage.getItem(`spectator-game:${gameId}`)).toBeTruthy()
  })
})
