import React, { useMemo } from 'react'
import { browserGameStore } from '../spectators/browser'
import { createWatchedGame } from '../spectators/moves'
import { loadOrCreatePlayerId } from '../spectators/playerId'
import { createSpectatorId, type GameStore } from '../spectators/store'

interface WatchEntryProps {
  onOpen: (gameId: string) => void
  store?: GameStore
  playerStorage?: Storage
  createId?: () => string
}

const WatchEntry: React.FC<WatchEntryProps> = ({
  onOpen,
  store,
  playerStorage,
  createId = createSpectatorId,
}) => {
  const gameStore = useMemo(() => store ?? browserGameStore(), [store])
  const storage = playerStorage ?? window.sessionStorage

  const open = () => {
    const playerId = loadOrCreatePlayerId(storage, createId)
    const gameId = createId()
    createWatchedGame(gameStore, { id: gameId, whiteId: playerId })
    onOpen(gameId)
  }

  return (
    <section className="control-card" aria-labelledby="watch-entry-title">
      <p className="control-card__eyebrow">Spectators</p>
      <h2 id="watch-entry-title" className="control-section-title">Share a board</h2>
      <p>Anyone with the watch link can follow the game. Only a seated player can move.</p>
      <div className="control-button-stack">
        <button type="button" className="control-button control-button--primary" onClick={open}>
          Watch this game
        </button>
      </div>
    </section>
  )
}

export default WatchEntry
