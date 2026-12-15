import React, { useEffect, useState } from 'react'
import { pgnDownload } from '../rooms/archive'
import { replayPosition } from '../rooms/replay'
import { createFetchGameClient, type GameClient } from '../rooms/client'
import type { SharedGame } from '../rooms/types'
import ChessBoard from './ChessBoard'

const defaultClient = createFetchGameClient()

interface GameReplayProps {
  gameId: string
  client?: GameClient
}

const GameReplay: React.FC<GameReplayProps> = ({ gameId, client = defaultClient }) => {
  const [game, setGame] = useState<SharedGame | null>(null)
  const [missing, setMissing] = useState(false)
  const [ply, setPly] = useState(0)

  useEffect(() => {
    let cancelled = false
    setGame(null)
    setMissing(false)
    void client.read(gameId).then((result) => {
      if (cancelled) return
      if (!result.ok) {
        setMissing(true)
        return
      }
      setGame(result.game)
      setPly(result.game.moves.length)
    })
    return () => {
      cancelled = true
    }
  }, [client, gameId])

  const total = game?.moves.length ?? 0
  const file = game ? pgnDownload(game) : null

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!(event.target instanceof Element) || event.target.closest('.board-grid')) return
    if (!game) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const step = event.key === 'ArrowLeft' ? -1 : 1
    setPly((current) => Math.max(0, Math.min(total, current + step)))
  }

  return (
    <section className="control-card" aria-label="Game replay" tabIndex={0} onKeyDown={onKeyDown}>
      <p className="control-card__eyebrow">Archive</p>
      <h2 className="control-card__title">Replay</h2>
      <a href="/games">My Games</a>
      {missing ? <p role="alert">This game is not available.</p> : null}
      {game === null && !missing ? <p>Loading game.</p> : null}
      {game && file ? (
        <>
          <p role="status">Move {ply} of {total}. Result {game.result}.</p>
          <div className="control-button-stack">
            <button type="button" onClick={() => setPly((current) => Math.max(0, current - 1))} disabled={ply === 0}>
              Previous move
            </button>
            <button
              type="button"
              onClick={() => setPly((current) => Math.min(total, current + 1))}
              disabled={ply === total}
            >
              Next move
            </button>
          </div>
          <ChessBoard
            gameState={replayPosition(game, ply)}
            onSquareClick={() => undefined}
            onPieceDrop={() => undefined}
            onDeselect={() => undefined}
          />
          <a href={file.href} download={file.filename}>Download PGN</a>
        </>
      ) : null}
    </section>
  )
}

export default GameReplay
