import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'jest-axe'
import SpectatorTable from '../SpectatorTable'
import { createMemoryHintBus } from '../../spectators/bus'
import { createWatchedGame, submitMove } from '../../spectators/moves'
import { SPECTATOR_PLAYER_KEY } from '../../spectators/playerId'
import { createStorageGameStore, MemoryGameStore } from '../../spectators/store'
import { position } from '../../test/chessTestUtils'

const whiteId = 'whiteply'
const blackId = 'blackply'

function createDataTransfer() {
  const data: Record<string, string> = {}
  return {
    setData: (type: string, value: string) => { data[type] = String(value) },
    getData: (type: string) => data[type] ?? '',
    clearData: () => { Object.keys(data).forEach((key) => delete data[key]) },
    dropEffect: 'move',
    effectAllowed: 'all',
    files: [] as File[],
    items: [] as DataTransferItem[],
    types: [] as string[],
  } as unknown as DataTransfer
}

describe('SpectatorTable', () => {
  it('says when the watched game is missing', () => {
    render(<SpectatorTable gameId="missing1" playerId="someone" store={new MemoryGameStore()} bus={createMemoryHintBus()} />)
    expect(screen.getByRole('status')).toHaveTextContent('This watched game is not available.')
  })

  it('lets a seated player move and shows the same position to a spectator', async () => {
    const user = userEvent.setup()
    const store = new MemoryGameStore()
    const bus = createMemoryHintBus()
    createWatchedGame(store, { id: 'abcd1234', whiteId, blackId })

    render(
      <>
        <SpectatorTable gameId="abcd1234" playerId={whiteId} store={store} bus={bus} now={() => 1_000} />
        <SpectatorTable gameId="abcd1234" playerId="watcher" store={store} bus={bus} now={() => 1_040} />
      </>
    )

    expect(screen.getByRole('heading', { name: 'You play White' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Spectating' })).toBeInTheDocument()
    expect(screen.getAllByText(/No moves yet/)).toHaveLength(2)

    await user.click(screen.getAllByLabelText(/e2 white pawn/i)[0])
    expect(screen.getAllByLabelText(/e2 white pawn/i)[0]).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getAllByLabelText(/e4 empty/i)[0])

    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['e4', 'e4'])
    expect(screen.getByText('Last move arrived in 40 ms.')).toBeInTheDocument()
    expect(screen.getAllByLabelText(/e4 white pawn/i)).toHaveLength(2)

    const hint = { gameId: 'abcd1234', revision: 1, submittedAt: 1_000, from: 'd2' as const, to: 'd4' as const }
    act(() => { bus.publish(hint) })
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['e4', 'e4'])
    expect(screen.getAllByLabelText(/d4 empty/i).length).toBeGreaterThan(0)
  })

  it('does not move a piece for a spectator or for the seated player when it is not their turn', async () => {
    const user = userEvent.setup()
    const store = new MemoryGameStore()
    const bus = createMemoryHintBus()
    createWatchedGame(store, { id: 'abcd1234', whiteId, blackId })
    render(<SpectatorTable gameId="abcd1234" playerId="watcher" store={store} bus={bus} />)

    await user.click(screen.getByLabelText(/e2 white pawn/i))
    expect(screen.getByLabelText(/e2 white pawn/i)).not.toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText(/e4 empty/i)).toBeInTheDocument()

    const dt = createDataTransfer()
    const piece = screen.getByLabelText(/e2 white pawn/i).querySelector('.chess-piece') as HTMLElement
    fireEvent.dragStart(piece, { dataTransfer: dt })
    fireEvent.drop(screen.getByLabelText(/e4 empty/i), { dataTransfer: dt })
    expect(screen.getByLabelText(/e2 white pawn/i)).toBeInTheDocument()
  })

  it('refuses a drop that is not legal and clears a selection with Escape', async () => {
    const user = userEvent.setup()
    const store = new MemoryGameStore()
    createWatchedGame(store, { id: 'abcd1234', whiteId })
    render(<SpectatorTable gameId="abcd1234" playerId={whiteId} store={store} bus={createMemoryHintBus()} />)

    const pawn = screen.getByLabelText(/e2 white pawn/i)
    await user.click(pawn)
    fireEvent.keyDown(pawn, { key: 'Escape' })
    expect(pawn).not.toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByLabelText(/e2 white pawn/i))
    await user.click(screen.getByLabelText(/d5 empty/i))
    expect(screen.getByLabelText(/e2 white pawn/i)).not.toHaveAttribute('aria-pressed', 'true')

    const dt = createDataTransfer()
    fireEvent.dragStart(screen.getByLabelText(/e2 white pawn/i).querySelector('.chess-piece') as HTMLElement, { dataTransfer: dt })
    fireEvent.drop(screen.getByLabelText(/e5 empty/i), { dataTransfer: dt })
    expect(store.read('abcd1234')?.revision).toBe(0)
    expect(screen.getByLabelText(/e2 white pawn/i)).toBeInTheDocument()
  })

  it('drops a legal move onto the board', () => {
    const store = new MemoryGameStore()
    const bus = createMemoryHintBus()
    createWatchedGame(store, { id: 'abcd1234', whiteId })
    render(<SpectatorTable gameId="abcd1234" playerId={whiteId} store={store} bus={bus} now={() => 50} />)
    const dt = createDataTransfer()
    fireEvent.dragStart(screen.getByLabelText(/e2 white pawn/i).querySelector('.chess-piece') as HTMLElement, { dataTransfer: dt })
    fireEvent.drop(screen.getByLabelText(/e4 empty/i), { dataTransfer: dt })
    expect(screen.getByRole('listitem')).toHaveTextContent('e4')
    expect(store.read('abcd1234')?.revision).toBe(1)
  })

  it('catches a missed move from the store when the window becomes visible', () => {
    const store = new MemoryGameStore()
    const bus = createMemoryHintBus()
    createWatchedGame(store, { id: 'abcd1234', whiteId, blackId })
    render(<SpectatorTable gameId="abcd1234" playerId="watcher" store={store} bus={bus} />)

    submitMove(store, { gameId: 'abcd1234', playerId: whiteId, from: 'e2', to: 'e4', now: 1 })
    let visibility: DocumentVisibilityState = 'hidden'
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.getByText(/No moves yet/)).toBeInTheDocument()

    visibility = 'visible'
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.getByRole('listitem')).toHaveTextContent('e4')

    submitMove(store, { gameId: 'abcd1234', playerId: blackId, from: 'e7', to: 'e5', now: 2 })
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['e4', 'e5'])
  })

  it('shows a slow arrival past the 200 ms target', () => {
    const store = new MemoryGameStore()
    const bus = createMemoryHintBus()
    createWatchedGame(store, { id: 'abcd1234', whiteId })
    let now = 1_000
    render(<SpectatorTable gameId="abcd1234" playerId="watcher" store={store} bus={bus} now={() => now} />)
    const submitted = submitMove(store, { gameId: 'abcd1234', playerId: whiteId, from: 'e2', to: 'e4', now: 1_000 })
    if (!submitted.ok) throw new Error('setup')
    now = 1_250
    act(() => { bus.publish(submitted.hint) })
    expect(screen.getByText('Last move arrived in 250 ms, past the 200 ms target.')).toBeInTheDocument()
  })

  it('promotes a pawn and can cancel the choice', async () => {
    const user = userEvent.setup()
    const store = new MemoryGameStore()
    const state = position({
      e7: { type: 'pawn', color: 'white', hasMoved: true },
      a1: { type: 'king', color: 'white', hasMoved: true },
      a8: { type: 'king', color: 'black', hasMoved: true },
    })
    createWatchedGame(store, { id: 'promote1', whiteId, state })
    const view = render(<SpectatorTable gameId="promote1" playerId={whiteId} store={store} bus={createMemoryHintBus()} />)

    await user.click(screen.getByLabelText(/e7 white pawn/i))
    await user.click(screen.getByLabelText(/e8 empty/i))
    expect(screen.getByRole('dialog', { name: 'Promote Pawn' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(store.read('promote1')?.revision).toBe(0)

    await user.click(screen.getByLabelText(/e7 white pawn/i))
    await user.click(screen.getByLabelText(/e8 empty/i))
    await user.click(screen.getByRole('button', { name: 'White Queen' }))
    expect(screen.getByLabelText(/e8 white queen/i)).toBeInTheDocument()
    expect(store.read('promote1')?.revision).toBe(1)
    view.unmount()
  })

  it('orients the board for Black and keeps three spectators together', () => {
    const store = new MemoryGameStore()
    const bus = createMemoryHintBus()
    createWatchedGame(store, { id: 'abcd1234', whiteId, blackId })
    render(
      <>
        <SpectatorTable gameId="abcd1234" playerId={blackId} store={store} bus={bus} />
        <SpectatorTable gameId="abcd1234" playerId="one" store={store} bus={bus} />
        <SpectatorTable gameId="abcd1234" playerId="two" store={store} bus={bus} />
        <SpectatorTable gameId="abcd1234" playerId="three" store={store} bus={bus} />
      </>
    )
    expect(screen.getByRole('heading', { name: 'You play Black' })).toBeInTheDocument()
    expect(document.querySelector('.chess-square')?.getAttribute('data-square')).toBe('h1')
    expect(screen.getAllByRole('heading', { name: 'Spectating' })).toHaveLength(3)

    const submitted = submitMove(store, { gameId: 'abcd1234', playerId: whiteId, from: 'e2', to: 'e4', now: 5 })
    if (!submitted.ok) throw new Error('setup')
    act(() => { bus.publish(submitted.hint) })
    expect(screen.getAllByRole('listitem').filter((item) => item.textContent === 'e4')).toHaveLength(4)
  })

  it('copies the watch link', async () => {
    const user = userEvent.setup()
    const store = new MemoryGameStore()
    createWatchedGame(store, { id: 'abcd1234', whiteId })
    const writeText = vi.fn().mockResolvedValue(undefined)
    render(
      <SpectatorTable
        gameId="abcd1234"
        playerId={whiteId}
        store={store}
        bus={createMemoryHintBus()}
        origin="http://localhost:3000"
        writeText={writeText}
      />
    )
    const panel = screen.getByRole('region', { name: 'You play White' })
    expect(within(panel).getByLabelText('Watch link')).toHaveValue('http://localhost:3000/watch/abcd1234')
    expect(within(panel).getByRole('link', { name: 'Local game' })).toHaveAttribute('href', '/')
    await user.click(screen.getByRole('button', { name: 'Copy watch link' }))
    expect(writeText).toHaveBeenCalledWith('http://localhost:3000/watch/abcd1234')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('keeps the copy button unchanged when the clipboard fails', async () => {
    const user = userEvent.setup()
    const store = new MemoryGameStore()
    createWatchedGame(store, { id: 'abcd1234', whiteId })
    render(
      <SpectatorTable
        gameId="abcd1234"
        playerId={whiteId}
        store={store}
        bus={createMemoryHintBus()}
        writeText={async () => { throw new Error('denied') }}
      />
    )
    await user.click(screen.getByRole('button', { name: 'Copy watch link' }))
    expect(await screen.findByRole('button', { name: 'Copy watch link' })).toBeInTheDocument()
  })

  it('reads a saved seat from the browser store', () => {
    localStorage.clear()
    sessionStorage.clear()
    sessionStorage.setItem(SPECTATOR_PLAYER_KEY, whiteId)
    const store = createStorageGameStore(localStorage)
    createWatchedGame(store, { id: 'abcd1234', whiteId })
    render(<SpectatorTable gameId="abcd1234" />)
    expect(screen.getByRole('heading', { name: 'You play White' })).toBeInTheDocument()
  })

  it('lets a spectator take the empty black seat and answer e4', async () => {
    const user = userEvent.setup()
    const store = new MemoryGameStore()
    const bus = createMemoryHintBus()
    createWatchedGame(store, { id: 'abcd1234', whiteId })
    render(
      <>
        <SpectatorTable gameId="abcd1234" playerId={whiteId} store={store} bus={bus} />
        <SpectatorTable gameId="abcd1234" playerId={blackId} store={store} bus={bus} />
      </>
    )
    await user.click(screen.getByRole('button', { name: 'Sit as Black' }))
    expect(screen.getByRole('heading', { name: 'You play Black' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sit as Black' })).not.toBeInTheDocument()

    await user.click(screen.getAllByLabelText(/e2 white pawn/i)[0])
    await user.click(screen.getAllByLabelText(/e4 empty/i)[0])
    await user.click(screen.getAllByLabelText(/e7 black pawn/i)[1])
    await user.click(screen.getAllByLabelText(/e5 empty/i)[1])
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['e4', 'e5', 'e4', 'e5'])
  })

  it('drops a selection when the watched game changes at the same revision', async () => {
    const user = userEvent.setup()
    const store = new MemoryGameStore()
    const bus = createMemoryHintBus()
    createWatchedGame(store, { id: 'gameone1', whiteId })
    createWatchedGame(store, { id: 'gametwo2', whiteId })
    const view = render(<SpectatorTable gameId="gameone1" playerId={whiteId} store={store} bus={bus} />)
    await user.click(screen.getByLabelText(/e2 white pawn/i))
    expect(screen.getByLabelText(/e2 white pawn/i)).toHaveAttribute('aria-pressed', 'true')
    view.rerender(<SpectatorTable gameId="gametwo2" playerId={whiteId} store={store} bus={bus} />)
    expect(screen.getByLabelText(/e2 white pawn/i)).not.toHaveAttribute('aria-pressed', 'true')
  })

  it('closes promotion when the stored game has moved on', async () => {
    const user = userEvent.setup()
    const store = new MemoryGameStore()
    const state = position({
      e7: { type: 'pawn', color: 'white', hasMoved: true },
      a1: { type: 'king', color: 'white', hasMoved: true },
      a8: { type: 'king', color: 'black', hasMoved: true },
    })
    createWatchedGame(store, { id: 'promote1', whiteId, state })
    render(<SpectatorTable gameId="promote1" playerId={whiteId} store={store} bus={createMemoryHintBus()} />)
    await user.click(screen.getByLabelText(/e7 white pawn/i))
    await user.click(screen.getByLabelText(/e8 empty/i))
    expect(screen.getByRole('dialog', { name: 'Promote Pawn' })).toBeInTheDocument()
    const game = store.read('promote1')
    if (!game) throw new Error('setup')
    store.compareAndSwap('promote1', game.revision, {
      ...game,
      revision: game.revision + 1,
      state: { ...game.state, currentPlayer: 'black' },
    })
    await user.click(screen.getByRole('button', { name: 'White Queen' }))
    expect(screen.queryByRole('dialog', { name: 'Promote Pawn' })).not.toBeInTheDocument()
    expect(store.read('promote1')?.state.currentPlayer).toBe('black')
  })

  it('has no accessibility violations', async () => {
    const store = new MemoryGameStore()
    createWatchedGame(store, { id: 'abcd1234', whiteId })
    const { container } = render(
      <SpectatorTable gameId="abcd1234" playerId="watcher" store={store} bus={createMemoryHintBus()} />
    )
    expect(await axe(container)).toHaveNoViolations()
  })
})
