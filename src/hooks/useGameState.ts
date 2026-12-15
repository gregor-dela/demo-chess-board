import { Dispatch, useReducer } from 'react'
import { GameAction, GameState } from '../types/chess'
import { gameReducer, initialGameState, seedPositionCounts } from './gameReducer'
import { staticEvalWhiteCp } from '../utils/evalDisplay'

/**
 * Ovoj okoli `useReducer` za stanje igre. Skrbi izključno za inicializacijo
 * (z zasejanjem `positionCounts`) in izpostavi stanje ter `dispatch`.
 */
export const useGameState = (initialState: GameState = initialGameState): {
  gameState: GameState
  dispatch: Dispatch<GameAction>
} => {
  const [gameState, dispatch] = useReducer(gameReducer, initialState, (state) => {
    const seeded = seedPositionCounts(state)
    return {
      ...seeded,
      startEvalCp: staticEvalWhiteCp(state.board, state.currentPlayer, state.halfMoveClock),
    }
  })

  return { gameState, dispatch }
}
