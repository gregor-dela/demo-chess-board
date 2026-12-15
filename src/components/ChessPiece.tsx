import React from 'react'
import { ChessPieceProps, Square } from '../types/chess'
import PieceGlyph from './PieceGlyph'
import { isValidSquare, sanitizeSquareInput } from '../utils/board'

const ChessPiece: React.FC<ChessPieceProps> = ({
  piece,
  pieceSet,
  square,
  isSelected,
  onDragStart,
  onDragEnd
}) => {
  const handleDragStart = (e: React.DragEvent) => {
    try {
      const sanitized = sanitizeSquareInput(square)
      if (!sanitized || !isValidSquare(sanitized)) {
        console.error('Invalid square on drag start:', square)
        e.preventDefault()
        return
      }
      // Osveži drag feedback: drsna slika je kar figura sama (ostra, brez
      // zamegljenega privzetega duha), dovoljeno dejanje pa je "move".
      e.dataTransfer.effectAllowed = 'move'
      const el = e.currentTarget as HTMLElement
      if (typeof e.dataTransfer.setDragImage === 'function') {
        e.dataTransfer.setDragImage(el, el.offsetWidth / 2 || 0, el.offsetHeight / 2 || 0)
      }
      e.dataTransfer.setData('text/plain', sanitized)
      onDragStart(sanitized as Square)
    } catch (err) {
      console.error('Error during drag start:', err)
      e.preventDefault()
    }
  }

  const dragClasses = 'cursor-grab active:cursor-grabbing'
  const selectedClasses = isSelected ? 'scale-110' : ''
  const colorClasses =
    piece.color === 'white' ? 'chess-piece--white' : 'chess-piece--black'
  const typeClasses = `chess-piece--${piece.type}`

  return (
    <div
      className={`chess-piece ${colorClasses} ${typeClasses} ${dragClasses} ${selectedClasses}`}
      draggable
      onDragStart={handleDragStart}
      onDragEnd={onDragEnd}
      aria-hidden="true"
    >
      <PieceGlyph pieceSet={pieceSet} type={piece.type} color={piece.color} />
    </div>
  )
}

export default ChessPiece
