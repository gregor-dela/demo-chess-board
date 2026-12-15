import React from 'react'
import { ChessPiece, PieceColor, PieceSet } from '../types/chess'
import PieceGlyph from './PieceGlyph'

export interface CapturedPiecesBarProps {
  capturer: PieceColor
  pieces: ChessPiece[]
  pieceSet?: PieceSet
  advantage: number
}

const CapturedPiecesBarImpl: React.FC<CapturedPiecesBarProps> = ({
  capturer,
  pieces,
  pieceSet,
  advantage,
}) => {
  return (
    <div className="captured-bar" role="list" aria-label={`Pieces captured by ${capturer}`}>
      <div className="captured-bar__pieces">
        {pieces.length === 0 ? (
          <span className="captured-bar__empty">&nbsp;</span>
        ) : (
          pieces.map((piece, idx) => (
            <span
              key={`${capturer}-${piece.color}-${piece.type}-${idx}`}
              role="listitem"
              className={`captured-bar__piece captured-bar__piece--${piece.color}`}
              aria-label={`${piece.color} ${piece.type}`}
            >
              <PieceGlyph pieceSet={pieceSet} type={piece.type} color={piece.color} />
            </span>
          ))
        )}
      </div>
      {advantage > 0 && (
        <span className="captured-bar__advantage">+{advantage}</span>
      )}
    </div>
  )
}

// `React.memo`: ob spremembah stanja, ki ne vplivajo na zajete figure ali orientacijo
// (npr. predogled poteze ali napredek AI), se vrstica ne re-renderira.
export const CapturedPiecesBar = React.memo(CapturedPiecesBarImpl)
