import type { EngineMove, GameState, MoveAnnotation, PieceColor } from '../types/chess'
import { applyEngineMove } from '../utils/chessUtils'
import { computeGameStatus, isKingInCheck } from '../utils/moveValidation'
import { classifyMoveAnnotation } from './moveAnnotation'
import { isOpeningBookMove } from './openingBook'
import { search, withIsolatedSearchGlobals, type RepetitionContext } from './search'
import type { TTEntry } from './zobrist'

/** Globina, pri kateri ocenimo odigrano potezo in najboljšo potezo. */
export const ANNOTATION_DEPTH = 4

const opponentOf = (color: PieceColor): PieceColor => (color === 'white' ? 'black' : 'white')

const sameMove = (candidate: EngineMove | undefined, played: EngineMove): boolean =>
  !!candidate &&
  candidate.from === played.from &&
  candidate.to === played.to &&
  (candidate.promotion ?? null) === (played.promotion ?? null)

/**
 * Oznaka poteze iz pozicije pred njo.
 * Knjižna poteza ne gre v iskanje. Mat na plošči je Brilliant.
 * Najboljša poteza in odigrana linija se iščeta pri isti globini, z vidika strani na potezi.
 */
export function assessPlayedMove(
  state: GameState,
  move: EngineMove,
  depth = ANNOTATION_DEPTH
): MoveAnnotation | null {
  if (state.gameStatus !== 'active' && state.gameStatus !== 'check') return null
  if (isOpeningBookMove(state, move)) return classifyMoveAnnotation({ source: 'book' })

  const applied = applyEngineMove(
    state.board,
    move.from,
    move.to,
    state.castlingRights,
    state.enPassantTarget,
    { applyPromotion: true, promotionPiece: move.promotion ?? 'queen' }
  )
  if (!applied) return null

  const opponent = opponentOf(state.currentPlayer)
  if (computeGameStatus(applied.board, opponent, applied.nextRights, applied.nextEnPassant) === 'checkmate') {
    return classifyMoveAnnotation({ source: 'search', deliveredMate: true })
  }

  return withIsolatedSearchGlobals(() => {
    const tt = new Map<bigint, TTEntry>()
    const repetition = (): RepetitionContext => ({
      history: { ...(state.positionCounts ?? {}) },
      path: new Map(),
    })
    const clock = state.halfMoveClock ?? 0
    const best = search(
      state.board,
      state.currentPlayer,
      state.castlingRights,
      state.enPassantTarget,
      depth,
      -Infinity,
      Infinity,
      tt,
      0,
      clock,
      repetition()
    )
    const playedIsBest = sameMove(best.move, move)
    let playedScore = best.score
    if (!playedIsBest) {
      const nextClock = applied.captured || applied.moved.type === 'pawn' ? 0 : clock + 1
      // V šahu iskanje korena podaljša globino za eno plast, zato otroci tečejo pri `depth`, ne pri `depth - 1`.
      const replyDepth = isKingInCheck(state.board, state.currentPlayer) ? depth : Math.max(0, depth - 1)
      const reply = search(
        applied.board,
        opponent,
        applied.nextRights,
        applied.nextEnPassant,
        replyDepth,
        -Infinity,
        Infinity,
        new Map(),
        1,
        nextClock,
        repetition()
      )
      playedScore = -reply.score
    }
    return classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: best.score,
      playedScoreCp: playedScore,
      playedIsBest,
    })
  })
}
