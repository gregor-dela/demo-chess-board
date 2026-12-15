import React, { useMemo } from 'react'
import ChessBoard from './ChessBoard'
import EvalGraph from './EvalGraph'
import GameControls from './GameControls'
import { useChessGame } from '../hooks/useChessGame'
import { evalBarModel, evalPointsFromHistory, staticEvalWhiteCp } from '../utils/evalDisplay'

import PromotionDialog from './PromotionDialog'
import type { GameState } from '../types/chess'

interface ChessGameProps {
  initialState?: GameState
}

const ChessGame: React.FC<ChessGameProps> = ({ initialState }) => {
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
  } = useChessGame(initialState)

  const evaluation = useMemo(
    () => evalBarModel({
      whiteCp: staticEvalWhiteCp(gameState.board, gameState.currentPlayer, gameState.halfMoveClock),
      status: gameState.gameStatus,
      sideToMove: gameState.currentPlayer,
    }),
    [gameState.board, gameState.currentPlayer, gameState.halfMoveClock, gameState.gameStatus]
  )
  const evalPoints = useMemo(
    () => evalPointsFromHistory(gameState.moveHistory, gameState.startEvalCp ?? 0),
    [gameState.moveHistory, gameState.startEvalCp]
  )

  return (
    <div className="game-layout">
      <div className="game-layout__board">
        <div className="board-column">
        <ChessBoard
          gameState={gameState}
          evaluation={evaluation}
          previewMove={previewMove}
          onSquareClick={handleSquareClick}
          onPieceDrop={handlePieceDrop}
          onDeselect={handleDeselect}
        />
        <EvalGraph points={evalPoints} />
        </div>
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
