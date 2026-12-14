import { assessMoveLatency } from './latency'
import { resolveAttendance } from './attendance'
import type { Attendance, GameSeats } from './attendance'
import type { MoveHint } from './moves'
import type { GameState } from '../types/chess'
import type { GameStore } from './store'

export interface BoardClient {
  gameId: string
  playerId: string | null
  attendance: Attendance
  revision: number
  seats: GameSeats
  state: GameState
  paintCount: number
  latencyMs: number | null
  withinTarget: boolean | null
}

export function openBoard(store: GameStore, gameId: string, playerId: string | null): BoardClient | null {
  const game = store.read(gameId)
  if (!game) return null
  return {
    gameId,
    playerId,
    attendance: resolveAttendance(game.seats, playerId),
    revision: game.revision,
    state: game.state,
    seats: game.seats,
    paintCount: 0,
    latencyMs: null,
    withinTarget: null,
  }
}

/**
 * The hint only says that a revision exists. The painted position is read from the store,
 * so a repeated hint is ignored and a later hint includes any move that was missed.
 */
export function receiveHint(
  store: GameStore,
  board: BoardClient,
  hint: MoveHint,
  paintedAt: number,
): { board: BoardClient; status: 'duplicate' | 'caught-up' | 'ignored' } {
  if (hint.gameId !== board.gameId) return { board, status: 'ignored' }
  if (hint.revision <= board.revision) return { board, status: 'duplicate' }

  const game = store.read(board.gameId)
  if (!game || game.revision <= board.revision) return { board, status: 'duplicate' }

  const assessment = assessMoveLatency(hint.submittedAt, paintedAt)
  return {
    status: 'caught-up',
    board: {
      ...board,
      attendance: resolveAttendance(game.seats, board.playerId),
      revision: game.revision,
      state: game.state,
      seats: game.seats,
      paintCount: board.paintCount + 1,
      latencyMs: assessment.latencyMs,
      withinTarget: assessment.withinTarget,
    },
  }
}

export function refreshFromStore(
  store: GameStore,
  board: BoardClient,
): { board: BoardClient; status: 'unchanged' | 'caught-up' } {
  const game = store.read(board.gameId)
  if (!game || game.revision <= board.revision) return { board, status: 'unchanged' }
  return {
    status: 'caught-up',
    board: {
      ...board,
      attendance: resolveAttendance(game.seats, board.playerId),
      revision: game.revision,
      state: game.state,
      seats: game.seats,
      paintCount: board.paintCount + 1,
      latencyMs: null,
      withinTarget: null,
    },
  }
}
