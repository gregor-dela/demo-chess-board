import { initialGameState } from '../hooks/gameReducer'
import { applyMoveToState, createMoveFromState } from '../hooks/moveStateHelpers'
import type { GameState } from '../types/chess'
import type { ArchivedGame } from './types'

export function replayPosition(game: Pick<ArchivedGame, 'moves'>, ply: number): GameState {
  const target = Math.max(0, Math.min(ply, game.moves.length))
  let state = structuredClone(initialGameState)
  for (let index = 0; index < target; index += 1) {
    const move = game.moves[index]
    if (!move) throw new Error('Archived move is missing')
    const record = createMoveFromState(state, move.from, move.to, move.promotion, new Date(0))
    if (!record) throw new Error('Archived move is not legal')
    state = applyMoveToState(state, record)
  }
  return {
    ...state,
    selectedSquare: null,
    validMoves: [],
    pendingPromotion: null,
    orientation: 'whiteBottom',
  }
}
