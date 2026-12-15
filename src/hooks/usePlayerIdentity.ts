import { useCallback, useState } from 'react'
import {
  loadOrCreatePlayer,
  renamePlayer,
  savePlayer,
  type PlayerIdentity,
  type PlayerStorage,
} from '../utils/playerIdentity'

function browserStorage(): PlayerStorage {
  return window.localStorage
}

export function usePlayerIdentity(storage?: PlayerStorage): {
  player: PlayerIdentity
  updateDisplayName: (displayName: string) => boolean
} {
  const resolved = storage ?? browserStorage()
  const [player, setPlayer] = useState(() =>
    loadOrCreatePlayer(resolved, () => crypto.randomUUID())
  )

  const updateDisplayName = useCallback(
    (displayName: string) => {
      const next = renamePlayer(player, displayName)
      if (!next) return false
      savePlayer(resolved, next)
      setPlayer(next)
      return true
    },
    [player, resolved]
  )

  return { player, updateDisplayName }
}
