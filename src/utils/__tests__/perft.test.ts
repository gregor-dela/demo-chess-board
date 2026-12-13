import { describe, expect, test } from 'vitest'
import { createInitialBoard, createInitialCastlingRights, applyEngineMove } from '../chessUtils'
import { getValidMoves } from '../moveValidation'
import { getCoordinatesFromSquare, getSquareFromCoordinates } from '../board'
import { KIWIPETE_FEN, parseFen } from '../../test/chessTestUtils'
import type { Board, CastlingRights, PieceColor, PromotionPiece, Square } from '../../types/chess'

const PROMOTIONS: PromotionPiece[] = ['queen', 'rook', 'bishop', 'knight']

export function perft(
  board: Board,
  turn: PieceColor,
  rights: CastlingRights,
  enPassant: Square | null,
  depth: number
): number {
  if (depth === 0) return 1
  let nodes = 0
  const nextTurn: PieceColor = turn === 'white' ? 'black' : 'white'
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c]
      if (!p || p.color !== turn) continue
      const from = getSquareFromCoordinates(r, c)
      const targets = getValidMoves(board, from, turn, rights, enPassant)
      for (const to of targets) {
        const [tr] = getCoordinatesFromSquare(to)
        const isPromo = p.type === 'pawn' && ((turn === 'white' && tr === 0) || (turn === 'black' && tr === 7))
        if (depth === 1) {
          nodes += isPromo ? 4 : 1
          continue
        }
        if (isPromo) {
          for (const promo of PROMOTIONS) {
            const applied = applyEngineMove(board, from, to, rights, enPassant, {
              applyPromotion: true,
              promotionPiece: promo,
            })
            if (applied) {
              nodes += perft(applied.board, nextTurn, applied.nextRights, applied.nextEnPassant, depth - 1)
            }
          }
        } else {
          const applied = applyEngineMove(board, from, to, rights, enPassant, {
            applyPromotion: true,
          })
          if (applied) {
            nodes += perft(applied.board, nextTurn, applied.nextRights, applied.nextEnPassant, depth - 1)
          }
        }
      }
    }
  }
  return nodes
}

describe('perft legal move generator baseline (Task 16)', () => {
  test('initial position depths 1–4 match standard perft counts without mutating input board', () => {
    const board = createInitialBoard()
    const snapshot = structuredClone(board)
    const rights = createInitialCastlingRights()
    const startCounts = [1, 2, 3, 4].map((d) => perft(board, 'white', rights, null, d))
    expect(startCounts).toEqual([20, 400, 8902, 197281])
    expect(board).toEqual(snapshot)
  }, 60000)

  test('Kiwipete position depths 1–3 match standard perft counts without mutating input board', () => {
    const pos = parseFen(KIWIPETE_FEN)
    const snapshot = structuredClone(pos.board)
    const secondCounts = [1, 2, 3].map((d) => perft(pos.board, pos.turn, pos.rights, pos.enPassant, d))
    expect(secondCounts).toEqual([48, 2039, 97862])
    expect(pos.board).toEqual(snapshot)
  }, 60000)
})
