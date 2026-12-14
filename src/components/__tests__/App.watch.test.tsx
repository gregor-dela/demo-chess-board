import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../../App'
import { createWatchedGame } from '../../spectators/moves'
import { SPECTATOR_PLAYER_KEY } from '../../spectators/playerId'
import { createStorageGameStore } from '../../spectators/store'

describe('App watch route', () => {
  afterEach(() => {
    window.history.pushState({}, '', '/')
    localStorage.clear()
    sessionStorage.clear()
  })

  it('opens a watched game for the player who created it', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Watch this game' }))
    expect(await screen.findByRole('heading', { name: 'You play White' })).toBeInTheDocument()
    expect((screen.getByLabelText('Watch link') as HTMLInputElement).value).toMatch(/\/watch\/[a-z0-9]{8}$/)
    expect(screen.queryByRole('button', { name: 'Toggle game mode' })).not.toBeInTheDocument()
  })

  it('shows a spectator when the saved player does not hold a seat', () => {
    const store = createStorageGameStore(localStorage)
    createWatchedGame(store, { id: 'abcd1234', whiteId: 'seated01' })
    sessionStorage.setItem(SPECTATOR_PLAYER_KEY, 'watchr01')
    window.history.pushState({}, '', '/watch/abcd1234')
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Spectating' })).toBeInTheDocument()
    expect(screen.getByText(/You cannot move pieces/)).toBeInTheDocument()
  })
})
