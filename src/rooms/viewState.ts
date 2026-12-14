import { initialGameState } from '../hooks/gameReducer'
import type { GameState, PendingPromotion, Square } from '../types/chess'
import type { RoomView } from './types'

export function viewToGameState(
  view: RoomView,
  selection: {
    selectedSquare: Square | null
    validMoves: Square[]
    pendingPromotion: PendingPromotion | null
  },
): GameState {
  return {
    ...initialGameState,
    board: view.board,
    currentPlayer: view.currentPlayer,
    gameStatus: view.gameStatus,
    castlingRights: view.castlingRights,
    enPassantTarget: view.enPassantTarget,
    halfMoveClock: view.halfMoveClock,
    orientation: view.you === 'black' ? 'blackBottom' : 'whiteBottom',
    selectedSquare: selection.selectedSquare,
    validMoves: selection.validMoves,
    pendingPromotion: selection.pendingPromotion,
    isInCheck: view.gameStatus === 'check' || view.gameStatus === 'checkmate',
    moveHistory: view.moves.map((move) => ({
      from: move.from,
      to: move.to,
      notation: move.notation,
      piece: { ...move.piece, hasMoved: true },
      captured: move.captured ? { ...move.captured, hasMoved: true } : undefined,
      promotion: move.promotion,
      timestamp: new Date(0),
      prevHasMoved: true,
      prevCastlingRights: view.castlingRights,
    })),
    mode: 'pvp',
  }
}
