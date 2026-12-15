import React, { useCallback, useMemo, useRef, useState } from 'react'
import ChessSquare from './ChessSquare'
import ErrorBoundary from './ErrorBoundary'
import { CapturedPiecesBar } from './CapturedPieces'
import { summarizeCaptures } from '../utils/capturedPieces'
import { ChessBoardProps, ChessPiece, Square } from '../types/chess'
import { getSquareColor, getCoordinatesFromSquare } from '../utils/board'
import { getBoardThemePalette } from '../utils/boardThemes'
import type { EvalBarModel } from '../utils/evalDisplay'
import EvalBar from './EvalBar'

const ChessBoard: React.FC<ChessBoardProps & { evaluation?: EvalBarModel }> = ({
  gameState,
  previewMove,
  evaluation,
  onSquareClick,
  onPieceDrop,
  onDeselect
}) => {
  const isWhiteBottom = gameState.orientation === 'whiteBottom'
  const files = isWhiteBottom ? ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] : ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a']
  const ranks = isWhiteBottom ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8]
  const themePalette = getBoardThemePalette(gameState.boardTheme)

  // Vrstni red polj v DOM (za roving tabindex in navigacijo s puščicami).
  const renderedOrder = ranks.flatMap((rank) => files.map((file) => `${file}${rank}` as Square))

  // Roving tabindex: v zaporedju Tab je le eno polje; med polji se premikamo s puščicami.
  const [activeSquare, setActiveSquare] = useState<Square | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const tabbableSquare = activeSquare ?? renderedOrder[0]

  // Vrednosti, ki veljajo za vsa polja, izračunamo enkrat na render.
  // Prej se je `lastMove` bral znotraj zanke (64× redundantno), `validMoves`
  // pa je linearno iskal z `includes` za vsako polje posebej.
  const validMoveSet = useMemo(() => new Set(gameState.validMoves), [gameState.validMoves])
  const capturedSummary = useMemo(
    () => summarizeCaptures(gameState.moveHistory),
    [gameState.moveHistory]
  )
  const lastMove = gameState.moveHistory.length > 0
    ? gameState.moveHistory[gameState.moveHistory.length - 1]
    : null
  // Predogled poteze (hover/fokus v vrstici zgodovine) je UI stanje in prihaja kot
  // prop, ne iz `gameState` — zato hover ne re-renderira kontrolnega panela.
  const preview = previewMove
  const { board, currentPlayer } = gameState

  // Premove (vnaprej nastavljena poteza) iz stanja igre.
  const premove = gameState.premove

  // Ali je aktiven premove način (človek čaka na AI): za takojšnjo izbiro s klikom.
  const aiColor = gameState.aiSettings?.aiPlays ?? 'black'
  const isPremoveTurn =
    gameState.mode === 'pvai' &&
    currentPlayer === aiColor &&
    (gameState.gameStatus === 'active' || gameState.gameStatus === 'check')
  const humanColor = aiColor === 'white' ? 'black' : 'white'

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const arrowKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']
    if (!arrowKeys.includes(e.key)) return
    const from = (e.target as HTMLElement).getAttribute('data-square')
    if (!from) return
    const index = renderedOrder.indexOf(from as Square)
    if (index === -1) return

    const col = index % 8
    let next = index
    if (e.key === 'ArrowRight' && col < 7) next = index + 1
    else if (e.key === 'ArrowLeft' && col > 0) next = index - 1
    else if (e.key === 'ArrowDown' && index + 8 < 64) next = index + 8
    else if (e.key === 'ArrowUp' && index - 8 >= 0) next = index - 8
    else return

    e.preventDefault()
    const target = renderedOrder[next]
    setActiveSquare(target)
    gridRef.current?.querySelector<HTMLElement>(`[data-square="${target}"]`)?.focus()
  }

  const handleGridFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    const square = (e.target as HTMLElement).getAttribute('data-square')
    if (square) setActiveSquare(square as Square)
  }

  // Takojšnja izbira (issue: hitrejše vlečenje): ob pritisku z miško se figura
  // izbere in prikažejo se veljavne poteze, še preden se sproži nativni drag —
  // tako se odzivnost približa chess.com.
  const handleSquarePointerDown = useCallback((square: Square, e: React.PointerEvent): boolean => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return false
    // Če je že izbrana figura in je to veljaven cilj (npr. zajem ali ponovni zajem premove),
    // prepustimo razrešitev cilja dogodku click namesto ponovne izbire.
    if (gameState.selectedSquare && validMoveSet.has(square)) return false
    const [row, col] = getCoordinatesFromSquare(square)
    const piece = board[row][col]
    if (!piece) return false
    if (isPremoveTurn) {
      if (piece.color === humanColor) {
        onSquareClick(square)
        return true
      }
      return false
    }
    if (piece.color === currentPlayer) {
      onSquareClick(square)
      return true
    }
    return false
  }, [board, currentPlayer, isPremoveTurn, humanColor, gameState.selectedSquare, validMoveSet, onSquareClick])

  return (
    <div className="board-stage">
      <CapturedPiecesBar
        capturer={isWhiteBottom ? 'white' : 'black'}
        pieces={isWhiteBottom ? capturedSummary.capturedByWhite : capturedSummary.capturedByBlack}
        advantage={isWhiteBottom ? capturedSummary.materialDiff : -capturedSummary.materialDiff}
      />
      <div className="board-stage__frame">
        <div className="board-stage__ranks" aria-hidden="true">
          {ranks.map(rank => (
            <div key={rank} className="board-stage__label">
              {rank}
            </div>
          ))}
        </div>

        <div className="board-stage__main">
            <div className="board-stage__grid-row">
            {evaluation && (
              <EvalBar model={evaluation} orientation={gameState.orientation} />
            )}
            <div className="board-stage__board">
            <ErrorBoundary>
            <div
              className="board-grid"
              role="group"
              aria-label="Chess board"
              data-board-theme={themePalette.id}
              ref={gridRef}
              onKeyDown={handleGridKeyDown}
              onFocus={handleGridFocus}
              style={{
                '--board-light': themePalette.light,
                '--board-dark': themePalette.dark,
              } as React.CSSProperties}
            >
              {ranks.map(rank =>
                files.map(file => {
                  const square = `${file}${rank}` as Square
                  const [row, col] = getCoordinatesFromSquare(square)
                  const piece = board[row][col]
                  const isSelected = gameState.selectedSquare === square
                  const isValidMove = validMoveSet.has(square)
                  const squareColor = getSquareColor(file, rank)
                  const isLastMove = !!lastMove && (lastMove.from === square || lastMove.to === square)
                  const isPreviewMove = !!preview && (preview.from === square || preview.to === square)
                  const isPremoveFrom = !!premove && premove.from === square
                  const isPremoveTo = !!premove && premove.to === square
                  const ghostPiece: ChessPiece | null = isPremoveTo && premove
                    ? { type: premove.pieceType, color: premove.color, hasMoved: true }
                    : null

                  return (
                    <ChessSquare
                      key={square}
                      square={square}
                      piece={piece}
                      isSelected={isSelected}
                      isValidMove={isValidMove}
                      squareColor={squareColor}
                      onSquareClick={onSquareClick}
                      onPieceDrop={onPieceDrop}
                      onDeselect={onDeselect}
                      onSquarePointerDown={handleSquarePointerDown}
                      currentSelected={gameState.selectedSquare}
                      isLastMove={isLastMove}
                      isPreviewMove={isPreviewMove}
                      isPremoveFrom={isPremoveFrom}
                      isPremoveTo={isPremoveTo}
                      ghostPiece={ghostPiece}
                      tabIndex={square === tabbableSquare ? 0 : -1}
                    />
                  )
                })
              )}
            </div>
            <div className="board-stage__files" aria-hidden="true">
              {files.map(file => (
                <div key={file} className="board-stage__label">
                  {file}
                </div>
              ))}
            </div>
            </ErrorBoundary>
            </div>
            </div>
        </div>
      </div>
      <CapturedPiecesBar
        capturer={isWhiteBottom ? 'black' : 'white'}
        pieces={isWhiteBottom ? capturedSummary.capturedByBlack : capturedSummary.capturedByWhite}
        advantage={isWhiteBottom ? -capturedSummary.materialDiff : capturedSummary.materialDiff}
      />
    </div>
  )
}

export default ChessBoard
