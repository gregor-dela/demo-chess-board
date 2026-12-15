import { Dispatch, useEffect, useRef } from 'react'
import { assessPlayedMove } from '../engine/assessPlayedMove'
import type { GameAction, GameState, Move, PromotionPiece } from '../types/chess'
import { applyMoveToState } from './moveStateHelpers'

const promotionOf = (move: Move): PromotionPiece | undefined =>
  move.promotion === 'queen' || move.promotion === 'rook' || move.promotion === 'bishop' || move.promotion === 'knight'
    ? move.promotion
    : undefined

/**
 * Po novi potezi zapiše oznako na zapis poteze.
 * Osnova je zadnje stanje, v katerem so vse poteze v zgodovini že označene.
 */
export function useMoveAnnotator(gameState: GameState, dispatch: Dispatch<GameAction>): void {
  const baseRef = useRef(gameState)

  useEffect(() => {
    const base = baseRef.current

    if (gameState.moveHistory.length < base.moveHistory.length) {
      baseRef.current = gameState
      return
    }

    const addedStart = base.moveHistory.length
    const added = gameState.moveHistory.slice(addedStart)
    let cursor = base
    const jobs: Array<{ index: number; move: Move; state: GameState }> = []
    for (let offset = 0; offset < added.length; offset++) {
      const move = added[offset]
      if (move.annotation === undefined) {
        jobs.push({ index: addedStart + offset, move, state: cursor })
      }
      cursor = applyMoveToState(cursor, move, false)
    }

    if (jobs.length === 0) {
      baseRef.current = gameState
      return
    }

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
  }, [gameState, dispatch])
}
