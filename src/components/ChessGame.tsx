import React from 'react'
import ChessBoard from './ChessBoard'
import GameControls from './GameControls'
import { useChessGame } from '../hooks/useChessGame'

import PromotionDialog from './PromotionDialog'
import type { GameState } from '../types/chess'
import type { FilePort } from '../shell/files'

interface ChessGameProps {
  initialState?: GameState
  filePort?: FilePort
  menuSubscribe?: (handler: (id: string) => void) => () => void
}

const ChessGame: React.FC<ChessGameProps> = ({ initialState, filePort, menuSubscribe }) => {
  const {
    gameState,
    previewMove,
    handleSquareClick,
    handlePieceDrop,
    handleDeselect,
    resetGame,
    undoMove,
    redoMove,
    completePromotion,
    cancelPromotion,
    cancelPremove,
    toggleOrientation,
    toggleMode,
    setAiSettings,
    setPreviewMove,
    setBoardTheme,
    retryAI,
    openPgn,
    savePgn,
    exportArchive,
    pgnNotice,
  } = useChessGame(initialState, filePort, menuSubscribe)

  return (
    <div className="game-layout">
      <div className="game-layout__board">
        <ChessBoard
          gameState={gameState}
          previewMove={previewMove}
          onSquareClick={handleSquareClick}
          onPieceDrop={handlePieceDrop}
          onDeselect={handleDeselect}
        />
      </div>
      <div className="game-layout__panel">
        <GameControls
          gameState={gameState}
          onResetGame={resetGame}
          onUndoMove={undoMove}
          onRedoMove={redoMove}
          onToggleOrientation={toggleOrientation}
          onToggleMode={toggleMode}
          onSetAiSettings={setAiSettings}
          onPreviewMove={setPreviewMove}
          onSetBoardTheme={setBoardTheme}
          onRetryAI={retryAI}
          onCancelPremove={cancelPremove}
          onOpenPgn={() => { void openPgn() }}
          onSavePgn={() => { void savePgn() }}
          onExportArchive={() => { void exportArchive() }}
          pgnNotice={pgnNotice}
        />
      </div>

      {/* Promotion dialog */}
      <PromotionDialog
        isOpen={!!gameState.pendingPromotion}
        color={gameState.pendingPromotion?.color || 'white'}
        onSelect={(p) => completePromotion(p)}
        onCancel={cancelPromotion}
      />
    </div>
  )
}

export default ChessGame
