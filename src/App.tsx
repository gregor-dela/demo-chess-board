import { useEffect, useState } from 'react'
import ChessGame from './components/ChessGame'
import SpectatorTable from './components/SpectatorTable'
import WatchEntry from './components/WatchEntry'
import { parseWatchRoute, watchPath } from './spectators/route'

function App() {
  const [path, setPath] = useState(() => window.location.pathname)
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const watched = parseWatchRoute(path)

  return (
    <div className="app-shell">
      <div className="app-shell__glow" aria-hidden="true" />
      <div className="app-shell__content">
        <header className="hero-panel">
          <p className="hero-panel__eyebrow">Tournament Room</p>
          <h1 className="hero-panel__title">Modern Chess Game</h1>
          <p className="hero-panel__subtitle">
            Editorial board-first interface for focused play, clear analysis,
            and a more modern tournament-room presentation.
          </p>
        </header>
        <main>
          {watched ? (
            <SpectatorTable gameId={watched.gameId} />
          ) : (
            <>
              <ChessGame />
              <WatchEntry
                onOpen={(gameId) => {
                  const next = watchPath(gameId)
                  window.history.pushState({}, '', next)
                  setPath(next)
                }}
              />
            </>
          )}
        </main>
      </div>
    </div>
  )
}

export default App
