import React, { useEffect, useState } from 'react'
import type { PromotionPiece, Square } from '../types/chess'
import { getPieceAtSquare } from '../utils/board'
import { getValidMoves } from '../utils/moveValidation'
import { isPromotionRank } from '../hooks/moveStateHelpers'
import { viewToGameState } from '../rooms/viewState'
import type { RoomView } from '../rooms/types'
import ChessBoard from './ChessBoard'
import PromotionDialog from './PromotionDialog'

interface RoomMatchProps {
  view: RoomView
  onMove: (move: { from: Square; to: Square; promotion?: PromotionPiece }) => void
}

const RoomMatch: React.FC<RoomMatchProps> = ({ view, onMove }) => {
  const [selected, setSelected] = useState<Square | null>(null)
  const [pending, setPending] = useState<{ from: Square; to: Square } | null>(null)
  const canMove = view.status === 'playing' && view.you === view.currentPlayer && pending === null
  const validMoves = selected && canMove && view.you
    ? getValidMoves(view.board, selected, view.you, view.castlingRights, view.enPassantTarget)
    : []

  useEffect(() => {
    setSelected(null)
    setPending(null)
  }, [view.code, view.revision, view.you, view.status])

  const choose = (from: Square, to: Square) => {
    if (view.status !== 'playing' || view.you !== view.currentPlayer || !view.you) return
    const piece = getPieceAtSquare(view.board, from)
    if (!piece || piece.color !== view.you) return
    const targets = getValidMoves(view.board, from, view.you, view.castlingRights, view.enPassantTarget)
    if (!targets.includes(to)) return
    if (piece.type === 'pawn' && isPromotionRank(to, piece.color)) {
      setSelected(from)
      setPending({ from, to })
      return
    }
    setSelected(null)
    onMove({ from, to })
  }

  const onSquareClick = (square: Square) => {
    if (!canMove || !view.you) return
    if (selected === square) {
      setSelected(null)
      return
    }
    if (selected && validMoves.includes(square)) {
      choose(selected, square)
      return
    }
    const piece = getPieceAtSquare(view.board, square)
    if (piece && piece.color === view.you) setSelected(square)
  }

  const gameState = viewToGameState(view, {
    selectedSquare: selected,
    validMoves,
    pendingPromotion: pending && view.you ? { from: pending.from, to: pending.to, color: view.you } : null,
  })

  return (
    <>
      <ChessBoard
        gameState={gameState}
        onSquareClick={onSquareClick}
        onPieceDrop={choose}
        onDeselect={() => setSelected(null)}
      />
      <PromotionDialog
        isOpen={pending !== null}
        color={view.you ?? 'white'}
        onSelect={(piece) => {
          if (!pending) return
          const from = pending.from
          const to = pending.to
          setPending(null)
          setSelected(null)
          onMove({ from, to, promotion: piece })
        }}
        onCancel={() => {
          setPending(null)
          setSelected(null)
        }}
      />
    </>
  )
}

export default RoomMatch
