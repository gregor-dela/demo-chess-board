import React, { useEffect, useState } from 'react'
import { usePlayerIdentity } from '../hooks/usePlayerIdentity'
import { pgnDownload } from '../rooms/archive'
import { createFetchGameClient, type GameClient } from '../rooms/client'
import type { ArchivedGame } from '../rooms/types'
import type { PlayerStorage } from '../utils/playerIdentity'

const defaultClient = createFetchGameClient()

interface MyGamesProps {
  client?: GameClient
  storage?: PlayerStorage
}

const MyGames: React.FC<MyGamesProps> = ({ client = defaultClient, storage }) => {
  const { player } = usePlayerIdentity(storage)
  const [games, setGames] = useState<ArchivedGame[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setGames(null)
    setError(null)
    void client.list(player.id).then((result) => {
      if (cancelled) return
      if (!result.ok || !('games' in result)) {
        setError('My games are unavailable.')
        return
      }
      setGames(result.games)
    })
    return () => {
      cancelled = true
    }
  }, [client, player.id])

  return (
    <section className="control-card" aria-labelledby="my-games-title">
      <p className="control-card__eyebrow">Archive</p>
      <h2 id="my-games-title" className="control-card__title">My Games</h2>
      <a href="/">Back to the board</a>
      {error ? <p role="alert">{error}</p> : null}
      {games === null && !error ? <p>Loading games.</p> : null}
      {games && games.length === 0 ? <p>No finished games.</p> : null}
      {games && games.length > 0 ? (
        <ul>
          {games.map((game) => {
            const file = pgnDownload(game)
            return (
              <li key={game.id}>
                <p>{game.result}</p>
                <time dateTime={game.createdAt}>{game.createdAt.slice(0, 10)}</time>
                <a href={file.href} download={file.filename}>Download PGN</a>
                <a href={`/game/${game.id}`}>Share</a>
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}

export default MyGames
