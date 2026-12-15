import { Dispatch, useEffect, useRef } from 'react'
import { assessPlayedMove } from '../engine/assessPlayedMove'
import type { GameAction, GameState, Move, PromotionPiece } from '../types/chess'
import { undoMoveInState } from './moveStateHelpers'

const promotionOf = (move: Move): PromotionPiece | undefined =>
  move.promotion === 'queen' || move.promotion === 'rook' || move.promotion === 'bishop' || move.promotion === 'knight'
    ? move.promotion
    : undefined

/**
 * Po novi potezi zapiše oznako na zapis poteze.
 * Stanje pred potezo dobi tako, da zgodovino od konca razveljavi.
 */
export function useMoveAnnotator(gameState: GameState, dispatch: Dispatch<GameAction>): void {
  const moveHistory = gameState.moveHistory
  const stateRef = useRef(gameState)
  stateRef.current = gameState

  useEffect(() => {
    let cursor = stateRef.current
    const jobs: Array<{ index: number; move: Move; state: GameState }> = []
    for (let index = moveHistory.length - 1; index >= 0; index--) {
      const move = cursor.moveHistory[cursor.moveHistory.length - 1]
      const before = undoMoveInState(cursor, move)
      if (move.annotation === undefined) {
        jobs.push({ index, move, state: before })
      }
      cursor = before
    }
    if (jobs.length === 0) return

    let cancelled = false
    const timer = setTimeout(() => {
      if (cancelled) return
      for (const job of jobs) {
        if (cancelled) return
        const annotation = assessPlayedMove(job.state, {
          from: job.move.from,
          to: job.move.to,
          promotion: promotionOf(job.move),
        })
        dispatch({
          type: 'SET_MOVE_ANNOTATION',
          index: job.index,
          from: job.move.from,
          to: job.move.to,
          annotation,
        })
      }
    }, 0)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [moveHistory, dispatch])
}
