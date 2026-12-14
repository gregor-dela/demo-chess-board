import { getPieceAtSquare } from '../../utils/board'
import { position } from '../../test/chessTestUtils'
import { MOVE_LATENCY_TARGET_MS } from '../latency'
import { claimSeat, createWatchedGame, submitMove } from '../moves'
import { openBoard, receiveHint, refreshFromStore } from '../follow'
import { MemoryGameStore, type GameStore } from '../store'

const whiteId = 'white-player'
const blackId = 'black-player'

function createTable(store: GameStore = new MemoryGameStore(), id = 'abcd1234') {
  const game = createWatchedGame(store, { id, whiteId, blackId })
  return { store, game, id }
}

describe('watched game session', () => {
  it('stores a move and publishes a hint that is not the move', () => {
    const { store, id } = createTable()
    const result = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e2',
      to: 'e4',
      now: 5_000,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.hint).toEqual({ gameId: id, revision: 1, submittedAt: 5_000 })
    expect(result.hint).not.toHaveProperty('from')
    expect(result.hint).not.toHaveProperty('to')
    expect(result.game.revision).toBe(1)
    expect(getPieceAtSquare(result.game.state.board, 'e4')?.type).toBe('pawn')
    expect(result.game.state.moveHistory.map((move) => move.notation)).toEqual(['e4'])
  })

  it('rejects a spectator move and leaves the stored game unchanged', () => {
    const { store, id } = createTable()
    const before = store.read(id)
    const result = submitMove(store, {
      gameId: id,
      playerId: 'watcher',
      from: 'e2',
      to: 'e4',
      now: 1,
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe('spectator')
    expect(store.read(id)).toEqual(before)
  })

  it('rejects a move when it is not that seat\'s turn', () => {
    const { store, id } = createTable()
    const result = submitMove(store, {
      gameId: id,
      playerId: blackId,
      from: 'e7',
      to: 'e5',
      now: 1,
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe('not_your_turn')
    expect(store.read(id)?.revision).toBe(0)
  })

  it('rejects an illegal move', () => {
    const { store, id } = createTable()
    const result = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e2',
      to: 'e5',
      now: 1,
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe('illegal')
    expect(store.read(id)?.revision).toBe(0)
  })

  it('rejects a move for a missing game', () => {
    const store = new MemoryGameStore()
    const result = submitMove(store, {
      gameId: 'missing1',
      playerId: whiteId,
      from: 'e2',
      to: 'e4',
      now: 1,
    })
    expect(result).toEqual({ ok: false, error: 'not_found', game: null })
  })

  it('does not advance when the same revision is no longer current', () => {
    const inner = new MemoryGameStore()
    const { id } = createTable(inner)
    const store: GameStore = {
      read: (gameId) => inner.read(gameId),
      create: (game) => inner.create(game),
      compareAndSwap: () => null,
    }
    const result = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e2',
      to: 'e4',
      now: 1,
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe('conflict')
    expect(inner.read(id)?.revision).toBe(0)
  })

  it('waits for a promotion piece and then stores one move', () => {
    const store = new MemoryGameStore()
    const id = 'promote1'
    const state = position({
      e7: { type: 'pawn', color: 'white', hasMoved: true },
      a1: { type: 'king', color: 'white', hasMoved: true },
      a8: { type: 'king', color: 'black', hasMoved: true },
    })
    createWatchedGame(store, { id, whiteId, state })

    const waiting = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e7',
      to: 'e8',
      now: 10,
    })
    expect(waiting.ok).toBe(false)
    if (waiting.ok) return
    expect(waiting.error).toBe('promotion')
    if (waiting.error !== 'promotion') return
    expect(waiting.from).toBe('e7')
    expect(waiting.to).toBe('e8')
    expect(waiting.color).toBe('white')
    expect(store.read(id)?.revision).toBe(0)

    const done = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e7',
      to: 'e8',
      promotion: 'queen',
      now: 20,
    })
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(done.game.revision).toBe(1)
    expect(getPieceAtSquare(done.game.state.board, 'e8')?.type).toBe('queen')
    expect(done.game.state.pendingPromotion).toBeNull()
  })

  it('refuses a finished game', () => {
    const store = new MemoryGameStore()
    const id = 'endedgm1'
    const state = position({
      a1: { type: 'king', color: 'white', hasMoved: true },
      a8: { type: 'king', color: 'black', hasMoved: true },
    })
    state.gameStatus = 'checkmate'
    createWatchedGame(store, { id, whiteId, state })
    const result = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'a1',
      to: 'a2',
      now: 1,
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe('illegal')
  })

  it('paints the stored position when a hint names a different move', () => {
    const { store, id } = createTable()
    const spectator = openBoard(store, id, 'watcher')
    expect(spectator?.attendance).toBe('spectator')
    const submitted = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e2',
      to: 'e4',
      now: 5_000,
    })
    if (!submitted.ok || !spectator) throw new Error('setup')

    const painted = receiveHint(
      store,
      spectator,
      { ...submitted.hint, from: 'd2', to: 'd4' },
      5_040,
    )

    expect(painted.status).toBe('caught-up')
    expect(getPieceAtSquare(painted.board.state.board, 'e4')?.type).toBe('pawn')
    expect(getPieceAtSquare(painted.board.state.board, 'd4')).toBeNull()
    expect(painted.board.state.moveHistory.map((move) => move.notation)).toEqual(['e4'])
    expect(painted.board.latencyMs).toBe(40)
    expect(painted.board.withinTarget).toBe(true)
    expect(painted.board.paintCount).toBe(1)
  })

  it('does not apply a duplicate broadcast', () => {
    const { store, id } = createTable()
    const spectator = openBoard(store, id, null)
    const submitted = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e2',
      to: 'e4',
      now: 100,
    })
    if (!submitted.ok || !spectator) throw new Error('setup')
    const first = receiveHint(store, spectator, submitted.hint, 120)
    const second = receiveHint(store, first.board, submitted.hint, 900)

    expect(second.status).toBe('duplicate')
    expect(second.board.paintCount).toBe(1)
    expect(second.board.revision).toBe(1)
    expect(second.board.latencyMs).toBe(20)
    expect(second.board.state.moveHistory).toHaveLength(1)
  })

  it('catches up through a later hint after a missed event', () => {
    const { store, id } = createTable()
    const spectator = openBoard(store, id, 'watcher')
    const first = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e2',
      to: 'e4',
      now: 100,
    })
    const second = submitMove(store, {
      gameId: id,
      playerId: blackId,
      from: 'e7',
      to: 'e5',
      now: 200,
    })
    if (!first.ok || !second.ok || !spectator) throw new Error('setup')

    const painted = receiveHint(store, spectator, second.hint, 230)

    expect(painted.status).toBe('caught-up')
    expect(painted.board.revision).toBe(2)
    expect(painted.board.state.moveHistory.map((move) => move.notation)).toEqual(['e4', 'e5'])
    expect(painted.board.latencyMs).toBe(30)
    expect(painted.board.paintCount).toBe(1)
  })

  it('reads the stored game when no broadcast arrives', () => {
    const { store, id } = createTable()
    const spectator = openBoard(store, id, null)
    const submitted = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e2',
      to: 'e4',
      now: 100,
    })
    if (!submitted.ok || !spectator) throw new Error('setup')

    const refreshed = refreshFromStore(store, spectator)
    expect(refreshed.status).toBe('caught-up')
    expect(refreshed.board.revision).toBe(1)
    expect(refreshed.board.latencyMs).toBeNull()
    expect(refreshed.board.state.moveHistory.map((move) => move.notation)).toEqual(['e4'])

    const again = refreshFromStore(store, refreshed.board)
    expect(again.status).toBe('unchanged')
    expect(again.board.paintCount).toBe(refreshed.board.paintCount)
  })

  it('clears a previous latency when a missed event is read from the store', () => {
    const { store, id } = createTable()
    const spectator = openBoard(store, id, null)
    const first = submitMove(store, { gameId: id, playerId: whiteId, from: 'e2', to: 'e4', now: 1_000 })
    if (!first.ok || !spectator) throw new Error('setup')
    const painted = receiveHint(store, spectator, first.hint, 1_040)
    expect(painted.board.latencyMs).toBe(40)
    const second = submitMove(store, { gameId: id, playerId: blackId, from: 'e7', to: 'e5', now: 2_000 })
    if (!second.ok) throw new Error('setup')
    const refreshed = refreshFromStore(store, painted.board)
    expect(refreshed.board.revision).toBe(2)
    expect(refreshed.board.latencyMs).toBeNull()
    expect(refreshed.board.withinTarget).toBeNull()
  })

  it('lets a second player take the empty black seat and answer', () => {
    const store = new MemoryGameStore()
    const id = 'seatblk1'
    createWatchedGame(store, { id, whiteId })
    const claimed = claimSeat(store, { gameId: id, playerId: blackId, seat: 'black' })
    expect(claimed.ok).toBe(true)
    if (!claimed.ok) return
    expect(claimed.game.seats.black).toBe(blackId)
    expect(openBoard(store, id, blackId)?.attendance).toBe('black')
    expect(claimSeat(store, { gameId: id, playerId: blackId, seat: 'black' }).ok).toBe(true)
    expect(claimSeat(new MemoryGameStore(), { gameId: 'missing1', playerId: blackId, seat: 'black' })).toEqual({
      ok: false,
      error: 'not_found',
      game: null,
    })

    const duplicate = claimSeat(store, { gameId: id, playerId: 'otherblk', seat: 'black' })
    expect(duplicate.ok).toBe(false)
    if (duplicate.ok) return
    expect(duplicate.error).toBe('taken')

    const whiteMove = submitMove(store, { gameId: id, playerId: whiteId, from: 'e2', to: 'e4', now: 1 })
    const blackMove = submitMove(store, { gameId: id, playerId: blackId, from: 'e7', to: 'e5', now: 2 })
    expect(whiteMove.ok).toBe(true)
    expect(blackMove.ok).toBe(true)
    if (!blackMove.ok) return
    expect(blackMove.game.state.moveHistory.map((move) => move.notation)).toEqual(['e4', 'e5'])
  })

  it('does not move a seated player onto the other seat', () => {
    const store = new MemoryGameStore()
    const id = 'seatblk2'
    createWatchedGame(store, { id, whiteId })
    const result = claimSeat(store, { gameId: id, playerId: whiteId, seat: 'black' })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toBe('seated')
    expect(store.read(id)?.seats.black).toBeNull()
  })

  it('ignores a hint for a different game and a hint ahead of the store', () => {
    const { store, id } = createTable()
    const spectator = openBoard(store, id, null)
    if (!spectator) throw new Error('setup')
    const other = receiveHint(store, spectator, { gameId: 'othergm1', revision: 1, submittedAt: 1 }, 2)
    expect(other.status).toBe('ignored')
    expect(other.board.paintCount).toBe(0)

    const ahead = receiveHint(store, spectator, { gameId: id, revision: 4, submittedAt: 1, from: 'e2', to: 'e4' }, 2)
    expect(ahead.status).toBe('duplicate')
    expect(ahead.board.revision).toBe(0)
    expect(getPieceAtSquare(ahead.board.state.board, 'e2')?.type).toBe('pawn')
  })

  it('gives three spectators the same stored position', () => {
    const { store, id } = createTable()
    const spectators = ['a', 'b', 'c'].map((playerId) => openBoard(store, id, playerId))
    expect(spectators.every((board) => board?.attendance === 'spectator')).toBe(true)
    const submitted = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e2',
      to: 'e4',
      now: 1_000,
    })
    if (!submitted.ok) throw new Error('setup')
    const painted = spectators.map((board) => receiveHint(store, board!, submitted.hint, 1_010).board)

    expect(new Set(painted.map((board) => board.revision))).toEqual(new Set([1]))
    expect(painted.map((board) => board.state.moveHistory[0]?.notation)).toEqual(['e4', 'e4', 'e4'])
    expect(painted.every((board) => board.latencyMs === 10 && board.withinTarget)).toBe(true)
    expect(painted[0].latencyMs).toBeLessThan(MOVE_LATENCY_TARGET_MS)
  })

  it('restores a seated player from the latest stored game on reconnect', () => {
    const { store, id } = createTable()
    const first = submitMove(store, { gameId: id, playerId: whiteId, from: 'e2', to: 'e4', now: 1 })
    const second = submitMove(store, { gameId: id, playerId: blackId, from: 'e7', to: 'e5', now: 2 })
    if (!first.ok || !second.ok) throw new Error('setup')

    const restored = openBoard(store, id, whiteId)
    const stranger = openBoard(store, id, null)
    expect(restored?.attendance).toBe('white')
    expect(restored?.revision).toBe(2)
    expect(restored?.state.moveHistory).toHaveLength(2)
    expect(stranger?.attendance).toBe('spectator')
    expect(stranger?.revision).toBe(2)
    expect(openBoard(store, 'missing1', whiteId)).toBeNull()
  })

  it('measures an immediate handoff under the 200 ms target', () => {
    const { store, id } = createTable()
    const spectator = openBoard(store, id, null)
    const submittedAt = Date.now()
    const submitted = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e2',
      to: 'e4',
      now: submittedAt,
    })
    if (!submitted.ok || !spectator) throw new Error('setup')
    const painted = receiveHint(store, spectator, submitted.hint, Date.now())
    expect(painted.board.latencyMs).toBeLessThan(MOVE_LATENCY_TARGET_MS)
    expect(painted.board.withinTarget).toBe(true)
  })

  it('reports a slow paint as past the target', () => {
    const { store, id } = createTable()
    const spectator = openBoard(store, id, null)
    const submitted = submitMove(store, {
      gameId: id,
      playerId: whiteId,
      from: 'e2',
      to: 'e4',
      now: 1_000,
    })
    if (!submitted.ok || !spectator) throw new Error('setup')
    const painted = receiveHint(store, spectator, submitted.hint, 1_250)
    expect(painted.board.latencyMs).toBe(250)
    expect(painted.board.withinTarget).toBe(false)
  })

  it('keeps a returned snapshot from mutating the store', () => {
    const { store, game } = createTable()
    game.revision = 99
    expect(store.read(game.id)?.revision).toBe(0)
  })
})

describe('createWatchedGame', () => {
  it('rejects an invalid id, an empty white seat, and a repeated seat', () => {
    const store = new MemoryGameStore()
    expect(() => createWatchedGame(store, { id: 'short', whiteId })).toThrow(/invalid game id/)
    expect(() => createWatchedGame(store, { id: 'abcd1234', whiteId: '' })).toThrow(/white seat/)
    expect(() => createWatchedGame(store, { id: 'abcd1234', whiteId, blackId: whiteId })).toThrow(/seats must differ/)
  })

  it('rejects a second create for the same id', () => {
    const store = new MemoryGameStore()
    createWatchedGame(store, { id: 'abcd1234', whiteId })
    expect(() => createWatchedGame(store, { id: 'abcd1234', whiteId })).toThrow(/exists/)
  })
})
