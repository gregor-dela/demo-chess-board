import React, { useEffect, useRef, useState } from 'react'
import type { PieceColor, PieceSet, PromotionPiece } from '../types/chess'
import PieceGlyph from './PieceGlyph'

export interface PromotionDialogProps {
  isOpen: boolean
  color: PieceColor
  pieceSet?: PieceSet
  onSelect: (piece: PromotionPiece) => void
  onCancel: () => void
}

const pieceOrder: PromotionPiece[] = ['queen', 'rook', 'bishop', 'knight']

const titleId = 'promotion-dialog-title'

const PromotionDialog: React.FC<PromotionDialogProps> = ({ isOpen, color, pieceSet, onSelect, onCancel }) => {
  const [selected, setSelected] = useState<PromotionPiece>('queen')
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const dialogRef = useRef<HTMLDivElement | null>(null)

  // Manage initial focus and restore focus to the opener when closing/unmounting
  useEffect(() => {
    if (!isOpen) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setSelected('queen')
    optionRefs.current[0]?.focus()
    return () => {
      if (opener && opener.isConnected) {
        opener.focus()
      }
    }
  }, [isOpen])

  if (!isOpen) return null

  const handleKeyDown: React.KeyboardEventHandler<HTMLDivElement> = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onCancel()
      return
    }

    if (e.key === 'Tab') {
      const container = dialogRef.current
      const focusables = container ? Array.from(
        container.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        )
      ).filter(el => !el.hasAttribute('disabled') && el.tabIndex !== -1) : []

      if (focusables.length > 0) {
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement as HTMLElement | null
        if (e.shiftKey) {
          if (active === first || !container?.contains(active)) {
            e.preventDefault()
            last.focus()
          }
        } else {
          if (active === last) {
            e.preventDefault()
            first.focus()
          }
        }
      }
      return
    }

    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      // Tab visits each button en route to Confirm without changing the choice.
      const focused = optionRefs.current.findIndex(button => button === e.target)
      const idx = focused >= 0 ? focused : pieceOrder.indexOf(selected)
      const nextIdx = (idx + (e.key === 'ArrowRight' ? 1 : -1) + pieceOrder.length) % pieceOrder.length
      setSelected(pieceOrder[nextIdx])
      optionRefs.current[nextIdx]?.focus()
    }
  }

  const pieceLabel = (p: string) => `${color === 'white' ? 'White' : 'Black'} ${p}`

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onKeyDown={handleKeyDown}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white text-slate-900 rounded-lg shadow-xl p-6 w-80 max-h-full overflow-y-auto"
      >
        <h2 id={titleId} className="text-lg font-bold mb-4">Promote Pawn</h2>
        <p className="text-sm text-gray-600 mb-3">Choose a piece to promote your pawn to:</p>
        <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          Promotion options. Use left and right arrows to select a piece, or press Enter on a piece to promote immediately.
        </p>
        <div className="grid grid-cols-2 gap-3 mb-4">
          {pieceOrder.map((p, idx) => (
            <button
              key={p}
              type="button"
              ref={(el) => { optionRefs.current[idx] = el }}
              className={`border rounded-lg py-2 px-3 text-sm font-semibold transition bg-white text-slate-800 hover:bg-slate-100 ${selected === p ? 'border-blue-600 ring-2 ring-blue-300' : 'border-gray-300 hover:border-gray-400'}`}
              onClick={() => onSelect(p)}
              aria-pressed={selected === p}
            >
              <span aria-hidden="true" className="mb-1 flex justify-center text-3xl leading-none">
                <PieceGlyph pieceSet={pieceSet} type={p} color={color} />
              </span>
              {pieceLabel(p.charAt(0).toUpperCase() + p.slice(1))}
            </button>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="bg-gray-200 hover:bg-gray-300 text-gray-800 font-semibold py-1 px-3 rounded"
          >Cancel</button>
          <button
            type="button"
            onClick={() => onSelect(selected)}
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-1 px-3 rounded"
          >Confirm {selected}</button>
        </div>
      </div>
    </div>
  )
}

export default PromotionDialog
