import React from 'react'
import ChessBoard from './ChessBoard'
import DailyPuzzle from './DailyPuzzle'
import GameControls from './GameControls'
import PlayerIdentity from './PlayerIdentity'
import { useChessGame } from '../hooks/useChessGame'
import { useDailyPuzzle } from '../hooks/useDailyPuzzle'

import PromotionDialog from './PromotionDialog'
import type { GameState } from '../types/chess'

interface ChessGameProps {
  initialState?: GameState
}

const ChessGame: React.FC<ChessGameProps> = ({ initialState }) => {
  const puzzle = useDailyPuzzle()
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
  } = useChessGame(initialState, { suspendAi: puzzle.solving })
  const board = puzzle.solving
    ? puzzle.view(gameState.boardTheme)
    : {
        gameState,
        previewMove,
        onSquareClick: handleSquareClick,
        onPieceDrop: handlePieceDrop,
        onDeselect: handleDeselect,
      }

  return (
    <div className="game-layout">
      <div className="game-layout__board">
        <ChessBoard
          gameState={board.gameState}
          previewMove={board.previewMove}
          onSquareClick={board.onSquareClick}
          onPieceDrop={board.onPieceDrop}
          onDeselect={board.onDeselect}
        />
      </div>
      <div className="game-layout__panel">
        <PlayerIdentity />
        <DailyPuzzle model={puzzle} />
        {puzzle.solving ? null : (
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
        )}
      </div>

      {puzzle.solving ? null : (
        <PromotionDialog
          isOpen={!!gameState.pendingPromotion}
          color={gameState.pendingPromotion?.color || 'white'}
          onSelect={(p) => completePromotion(p)}
          onCancel={cancelPromotion}
        />
      )}
    </div>
  )
}

export default ChessGame
