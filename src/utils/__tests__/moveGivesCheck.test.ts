import { describe, expect, it } from 'vitest'
import { createInitialBoard, createInitialCastlingRights, applyEngineMove } from '../chessUtils'
import { getValidMoves, isKingInCheck, moveGivesCheck } from '../moveValidation'
import { createEmptyBoard, setPiece, position } from '../../test/chessTestUtils'
import type { Board, CastlingRights, PieceColor, PieceType, Square } from '../../types/chess'
import { findKingPosition } from '../moveValidation'

const NO_RIGHTS: CastlingRights = {
  white: { kingSide: false, queenSide: false },
  black: { kingSide: false, queenSide: false },
}

const simulated = (
  board: Board,
  from: Square,
  to: Square,
  promotion: PieceType | undefined,
  enPassant: Square | null,
  opponent: PieceColor
): boolean => {
  const applied = applyEngineMove(board, from, to, NO_RIGHTS, enPassant, {
    applyPromotion: true,
    promotionPiece: promotion === 'knight' || promotion === 'bishop' || promotion === 'rook' || promotion === 'queen'
      ? promotion
      : 'queen',
  })
  if (!applied) return false
  const king = findKingPosition(applied.board, opponent)
  return isKingInCheck(applied.board, opponent, king)
}

const expectSameChecks = (
  board: Board,
  color: PieceColor,
  rights: CastlingRights,
  enPassant: Square | null,
  promotions: Array<PieceType | undefined> = [undefined]
) => {
  const opponent: PieceColor = color === 'white' ? 'black' : 'white'
  const king = findKingPosition(board, opponent)
  const snapshot = board.map(row => row.slice())
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c]
      if (!piece || piece.color !== color) continue
      const from = `${String.fromCharCode(97 + c)}${8 - r}` as Square
      for (const to of getValidMoves(board, from, color, rights, enPassant)) {
        const choices = piece.type === 'pawn' && (to[1] === '8' || to[1] === '1')
          ? (['queen', 'rook', 'bishop', 'knight'] as PieceType[])
          : promotions
        for (const promotion of choices) {
          const fast = moveGivesCheck(board, from, to, promotion, enPassant, opponent, king)
          const slow = simulated(board, from, to, promotion, enPassant, opponent)
          expect(fast, `${from}${to}${promotion ?? ''}`).toBe(slow)
          expect(board).toEqual(snapshot)
        }
      }
    }
  }
}

describe('moveGivesCheck', () => {
  it('matches the cloned simulation on the starting position', () => {
    const board = createInitialBoard()
    const before = board.map(row => row.slice())
    expectSameChecks(board, 'white', createInitialCastlingRights(), null)
    expect(board).toEqual(before)
  })

  it('matches discovered check, castling, en passant, and underpromotion', () => {
    const discovered = createEmptyBoard()
    setPiece(discovered, 'e1', { type: 'rook', color: 'white', hasMoved: true })
    setPiece(discovered, 'e2', { type: 'bishop', color: 'white', hasMoved: true })
    setPiece(discovered, 'e8', { type: 'king', color: 'black', hasMoved: true })
    setPiece(discovered, 'a1', { type: 'king', color: 'white', hasMoved: true })
    expectSameChecks(discovered, 'white', NO_RIGHTS, null)

    const castle = createEmptyBoard()
    setPiece(castle, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(castle, 'h1', { type: 'rook', color: 'white', hasMoved: false })
    setPiece(castle, 'a1', { type: 'rook', color: 'white', hasMoved: false })
    setPiece(castle, 'f8', { type: 'king', color: 'black', hasMoved: true })
    setPiece(castle, 'd8', { type: 'king', color: 'black', hasMoved: true })
    const castleRights: CastlingRights = {
      white: { kingSide: true, queenSide: true },
      black: { kingSide: false, queenSide: false },
    }
    // Two black kings is illegal; keep one king on f8 so kingside castling checks along the f-file.
    setPiece(castle, 'd8', null)
    expectSameChecks(castle, 'white', castleRights, null)

    const ep = position({
      d5: { type: 'pawn', color: 'white', hasMoved: true },
      e5: { type: 'pawn', color: 'black', hasMoved: true },
      d1: { type: 'rook', color: 'white', hasMoved: true },
      d8: { type: 'king', color: 'black', hasMoved: true },
      a1: { type: 'king', color: 'white', hasMoved: true },
    })
    expectSameChecks(ep.board, 'white', NO_RIGHTS, 'e6')

    const promo = position({
      e7: { type: 'pawn', color: 'white', hasMoved: true },
      c7: { type: 'king', color: 'black', hasMoved: true },
      a1: { type: 'king', color: 'white', hasMoved: true },
    })
    expectSameChecks(promo.board, 'white', NO_RIGHTS, null)
  })
})
