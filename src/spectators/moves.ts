import type { GameState, PieceColor, PromotionPiece, Square } from '../types/chess'
import { clearSelection, gameReducer, initialGameState } from '../hooks/gameReducer'
import { resolveAttendance, type Seat } from './attendance'
import type { GameStore, SpectatorGame } from './store'

export interface MoveHint {
  gameId: string
  revision: number
  submittedAt: number
  from?: Square
  to?: Square
}

export type SubmitResult =
  | { ok: true; game: SpectatorGame; hint: MoveHint }
  | { ok: false; error: 'not_found' | 'spectator' | 'not_your_turn' | 'illegal' | 'conflict'; game: SpectatorGame | null }
  | { ok: false; error: 'promotion'; game: SpectatorGame; from: Square; to: Square; color: PieceColor }

const GAME_ID = /^[a-z0-9]{8}$/

function canonical(state: GameState): GameState {
  return {
    ...clearSelection(state),
    pendingPromotion: null,
    orientation: 'whiteBottom',
    premove: null,
    premoveNotice: null,
    aiThinking: false,
    aiProgress: null,
    aiError: null,
    mode: 'pvp',
  }
}

export function createWatchedGame(
  store: GameStore,
  input: { id: string; whiteId: string; blackId?: string | null; state?: GameState },
): SpectatorGame {
  if (!GAME_ID.test(input.id)) throw new Error('invalid game id')
  if (!input.whiteId) throw new Error('white seat required')
  if (input.blackId && input.blackId === input.whiteId) throw new Error('seats must differ')
  const game: SpectatorGame = {
    id: input.id,
    revision: 0,
    seats: { white: input.whiteId, black: input.blackId ?? null },
    state: canonical(input.state ?? initialGameState),
  }
  store.create(game)
  const saved = store.read(input.id)
  if (!saved) throw new Error('exists')
  return saved
}

function commit(
  store: GameStore,
  current: SpectatorGame,
  nextState: GameState,
  now: number,
): SubmitResult {
  const next: SpectatorGame = {
    ...current,
    revision: current.revision + 1,
    state: canonical(nextState),
  }
  const saved = store.compareAndSwap(current.id, current.revision, next)
  if (!saved) return { ok: false, error: 'conflict', game: store.read(current.id) }
  return {
    ok: true,
    game: saved,
    hint: { gameId: saved.id, revision: saved.revision, submittedAt: now },
  }
}

export type ClaimResult =
  | { ok: true; game: SpectatorGame }
  | { ok: false; error: 'not_found' | 'taken' | 'seated'; game: SpectatorGame | null }

export function claimSeat(
  store: GameStore,
  input: { gameId: string; playerId: string; seat: Seat },
): ClaimResult {
  const current = store.read(input.gameId)
  if (!current) return { ok: false, error: 'not_found', game: null }
  const attendance = resolveAttendance(current.seats, input.playerId)
  if (attendance === input.seat) return { ok: true, game: current }
  if (attendance !== 'spectator') return { ok: false, error: 'seated', game: current }
  if (current.seats[input.seat]) return { ok: false, error: 'taken', game: current }
  const saved = store.compareAndSwap(current.id, current.revision, {
    ...current,
    revision: current.revision + 1,
    seats: { ...current.seats, [input.seat]: input.playerId },
  })
  if (!saved) {
    const latest = store.read(input.gameId)
    if (latest && resolveAttendance(latest.seats, input.playerId) === input.seat) {
      return { ok: true, game: latest }
    }
    return { ok: false, error: 'taken', game: latest }
  }
  return { ok: true, game: saved }
}

export function submitMove(
  store: GameStore,
  input: {
    gameId: string
    playerId: string
    from: Square
    to: Square
    promotion?: PromotionPiece
    now: number
  },
): SubmitResult {
  const current = store.read(input.gameId)
  if (!current) return { ok: false, error: 'not_found', game: null }

  const attendance = resolveAttendance(current.seats, input.playerId)
  if (attendance === 'spectator') return { ok: false, error: 'spectator', game: current }
  if (attendance !== current.state.currentPlayer) return { ok: false, error: 'not_your_turn', game: current }

  const timestamp = new Date(input.now)
  const selected = gameReducer(clearSelection(current.state), {
    type: 'SELECT_SQUARE',
    square: input.from,
    timestamp,
  })
  if (selected.selectedSquare !== input.from) return { ok: false, error: 'illegal', game: current }

  const moved = gameReducer(selected, {
    type: 'MAKE_MOVE',
    from: input.from,
    to: input.to,
    timestamp,
  })
  if (moved.pendingPromotion) {
    if (!input.promotion) {
      return {
        ok: false,
        error: 'promotion',
        game: current,
        from: input.from,
        to: input.to,
        color: moved.pendingPromotion.color,
      }
    }
    const done = gameReducer(moved, {
      type: 'COMPLETE_PROMOTION',
      piece: input.promotion,
      timestamp,
    })
    if (done.moveHistory.length === current.state.moveHistory.length) {
      return { ok: false, error: 'illegal', game: current }
    }
    return commit(store, current, done, input.now)
  }
  if (moved.moveHistory.length === current.state.moveHistory.length) {
    return { ok: false, error: 'illegal', game: current }
  }
  return commit(store, current, moved, input.now)
}
