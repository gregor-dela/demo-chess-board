import type { ChessPiece, Move } from '../types/chess'

export interface CapturedPiecesSummary {
  capturedByWhite: ChessPiece[]
  capturedByBlack: ChessPiece[]
  materialDiff: number
}

const PIECE_VALUE: Record<string, number> = {
  pawn: 1,
  knight: 3,
  bishop: 3,
  rook: 5,
  queen: 9,
}

export function summarizeCaptures(moveHistory: Move[]): CapturedPiecesSummary {
  const capturedByWhite: ChessPiece[] = []
  const capturedByBlack: ChessPiece[] = []

  for (const move of moveHistory) {
    if (!move.captured) continue
    if (move.piece.color === 'white') {
      capturedByWhite.push(move.captured)
    } else {
      capturedByBlack.push(move.captured)
    }
  }

  const sortPieces = (pieces: ChessPiece[]): ChessPiece[] =>
    [...pieces].sort((a, b) => PIECE_VALUE[a.type] - PIECE_VALUE[b.type])

  const sum = (pieces: ChessPiece[]) =>
    pieces.reduce((acc, p) => acc + PIECE_VALUE[p.type], 0)

  const sortedWhite = sortPieces(capturedByWhite)
  const sortedBlack = sortPieces(capturedByBlack)

  return {
    capturedByWhite: sortedWhite,
    capturedByBlack: sortedBlack,
    materialDiff: sum(sortedWhite) - sum(sortedBlack),
  }
}
