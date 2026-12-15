import React from 'react'
import type { GameClient } from '../rooms/client'
import { parseAppPage } from '../rooms/route'
import type { PlayerStorage } from '../utils/playerIdentity'
import ChessGame from './ChessGame'
import GameReplay from './GameReplay'
import MyGames from './MyGames'

interface AppPagesProps {
  href?: string
  gameClient?: GameClient
  storage?: PlayerStorage
}

const AppPages: React.FC<AppPagesProps> = ({ href, gameClient, storage }) => {
  const page = parseAppPage(href ?? window.location.href)
  if (page.page === 'games') return <MyGames client={gameClient} storage={storage} />
  if (page.page === 'replay') return <GameReplay gameId={page.id} client={gameClient} />
  return <ChessGame />
}

export default AppPages
