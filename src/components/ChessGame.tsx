import React from 'react'
import ChessBoard from './ChessBoard'
import GameControls from './GameControls'
import PlayerIdentity from './PlayerIdentity'
import RoomMatch from './RoomMatch'
import RoomPanel from './RoomPanel'
import { useChessGame } from '../hooks/useChessGame'
import { useRoomSession } from '../hooks/useRoomSession'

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
  const room = useRoomSession()
  const inRoom = room.phase === 'match' && room.view !== null

  return (
    <div className="game-layout">
      <div className="game-layout__board">
        {inRoom && room.view ? (
          <RoomMatch view={room.view} onMove={room.sendMove} />
        ) : (
          <ChessBoard
            gameState={gameState}
            previewMove={previewMove}
            onSquareClick={handleSquareClick}
            onPieceDrop={handlePieceDrop}
            onDeselect={handleDeselect}
          />
        )}
      </div>
      <div className="game-layout__panel">
        <nav aria-label="Archive">
          <a href="/games">My Games</a>
        </nav>
        <PlayerIdentity />
        <RoomPanel
          phase={room.phase}
          now={room.clockNow}
          error={room.error}
          shareUrl={room.shareUrl}
          pin={room.pin}
          view={room.view}
          onCreate={() => { void room.create() }}
          onTakeSeat={() => { void room.takeSeat() }}
          onSubmitPin={(pin) => { void room.submitPin(pin) }}
        />
        {inRoom ? null : (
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

      {/* Promotion dialog */}
      {inRoom ? null : (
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
