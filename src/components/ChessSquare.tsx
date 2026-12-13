import React from 'react'
import ChessPieceComponent from './ChessPiece'
import { ChessPiece, Square } from '../types/chess'
import { isValidSquare, isValidDragData } from '../utils/board'
import { getPieceSymbol } from '../utils/chessUtils'

interface ChessSquareProps {
  square: Square
  piece: ChessPiece | null
  isSelected: boolean
  isValidMove: boolean
  squareColor: 'light' | 'dark'
  onSquareClick: (square: Square) => void
  onPieceDrop: (from: Square, to: Square) => void
  onDeselect: () => void
  /** Vrne `true`, če je pointerdown že sprožil izbiro (da preskočimo podvojen `click`). */
  onSquarePointerDown?: (square: Square, e: React.PointerEvent) => boolean | void
  currentSelected: Square | null
  isLastMove?: boolean
  isPreviewMove?: boolean
  isPremoveFrom?: boolean
  isPremoveTo?: boolean
  ghostPiece?: ChessPiece | null
  tabIndex?: number
}

const ChessSquare: React.FC<ChessSquareProps> = ({
  square,
  piece,
  isSelected,
  isValidMove,
  squareColor,
  onSquareClick,
  onPieceDrop,
  onDeselect,
  onSquarePointerDown,
  currentSelected,
  isLastMove,
  isPreviewMove,
  isPremoveFrom,
  isPremoveTo,
  ghostPiece,
  tabIndex = 0
}) => {
  // Ali je izbiro na tem polju v tem gibu že sprožil pointerdown/dotik? Če da,
  // moramo preskočiti `click`, ki sledi istemu gibu — sicer bi dvojna izbira
  // istega polja v premove načinu takoj preklicala pravkar nastavljeno izbiro.
  const gestureSelectedRef = React.useRef(false)

  const handleClick = () => {
    if (gestureSelectedRef.current) {
      gestureSelectedRef.current = false
      return
    }
    onSquareClick(square)
  }

  const handlePointerDown = (e: React.PointerEvent) => {
    // Vsak nov pritisk začne nov gib: ponastavi zastavico glede na izid.
    gestureSelectedRef.current = onSquarePointerDown?.(square, e) === true
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    try {
      const data = e.dataTransfer.getData('text/plain')
      if (!isValidDragData(data)) {
        console.error('Invalid drag data:', data)
        return
      }
      const fromSquare = data as Square
      if (!isValidSquare(fromSquare) || !isValidSquare(square)) {
        console.error('Invalid square(s) in drop:', { fromSquare, toSquare: square })
        return
      }
      if (fromSquare === square) {
        // Prevent dropping onto the same square
        return
      }
      onPieceDrop(fromSquare, square)
    } catch (err) {
      console.error('Error handling drop event:', err)
    }
  }

  const handleDragStart = (dragSquare: Square) => {
    // Izbira je ob pritisku z miško že opravljena; ponoven SELECT_SQUARE istega
    // polja bi v premove načinu preklical pravkar nastavljeno izbiro.
    if (gestureSelectedRef.current) return
    onSquareClick(dragSquare)
  }

  // Touch support: tap to select, tap destination to move
  const handleTouchStart = () => {
    onSquareClick(square)
    // Dotik sam izbere polje; `click`, ki mu sledi, mora biti preskočen.
    gestureSelectedRef.current = true
  }

  const handleTouchEnd = () => {
    if (currentSelected && currentSelected !== square) {
      onPieceDrop(currentSelected as Square, square)
    }
  }

  const handleDragEnd = () => {
    // Drag end cleanup if needed
  }

  const squareClasses = [
    'chess-square',
    squareColor === 'light' ? 'chess-square-light' : 'chess-square-dark',
    isSelected ? 'chess-square-selected' : '',
    isValidMove ? 'chess-square-valid-move' : '',
    isLastMove ? 'chess-square-last-move ring-2 ring-yellow-400' : '',
    isPreviewMove ? 'chess-square-preview-move' : '',
    isPremoveFrom || isPremoveTo ? 'chess-square-premove' : '',
  ].filter(Boolean).join(' ')

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (!currentSelected) {
        onSquareClick(square)
      } else if (currentSelected !== square) {
        onPieceDrop(currentSelected as Square, square)
      }
    }
    // Escape odizbere izbrano figuro ali prekliče premove z izvornega ali ciljnega polja
    if (e.key === 'Escape' && (isSelected || isPremoveFrom || isPremoveTo)) {
      onDeselect()
    }
  }

  const pieceLabel = piece ? `${piece.color} ${piece.type}` : 'empty'
  const ariaLabel = `${square} ${pieceLabel}`

  return (
    <div
      className={squareClasses}
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      role="button"
      aria-label={ariaLabel}
      aria-pressed={isSelected || undefined}
      tabIndex={tabIndex}
      onKeyDown={handleKeyDown}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      data-square={square}
      data-square-color={squareColor}
    >
      {piece && (
        <ChessPieceComponent
          piece={piece}
          square={square}
          isSelected={isSelected}
          isValidMove={isValidMove}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        />
      )}
      {ghostPiece && (
        <span
          aria-hidden="true"
          data-testid={`premove-ghost-${square}`}
          className={`chess-piece-ghost ${ghostPiece.color === 'black' ? 'chess-piece-ghost--black' : ''}`}
        >
          {getPieceSymbol(ghostPiece.type, ghostPiece.color)}
        </span>
      )}
    </div>
  )
}

export default React.memo(ChessSquare)
