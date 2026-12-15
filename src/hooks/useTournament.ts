import { useEffect, useState } from 'react'
import {
  createFetchTournamentClient,
  tournamentErrorMessage,
  type TournamentClient,
  type TournamentClientResponse,
} from '../tournaments/client'
import type { TimeControlId, TournamentFormat, TournamentView } from '../tournaments/director'
import { loadOrCreatePlayer, type PlayerStorage } from '../utils/playerIdentity'

interface TournamentOptions {
  client?: TournamentClient
  storage?: PlayerStorage
  pollMs?: number
}

interface TournamentDraft {
  format: TournamentFormat
  timeControl: TimeControlId
  rounds?: number
}

const defaultClient = createFetchTournamentClient()

function browserStorage(): PlayerStorage {
  return window.localStorage
}

export function useTournament(options: TournamentOptions = {}) {
  const client = options.client ?? defaultClient
  const storage = options.storage ?? browserStorage()
  const pollMs = options.pollMs ?? 1000
  const [tournament, setTournament] = useState<TournamentView | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const tournamentId = tournament?.id ?? null
  const tournamentStatus = tournament?.status ?? null

  const apply = (result: TournamentClientResponse) => {
    if (result.ok) {
      setTournament(result.tournament)
      if (result.token) setToken(result.token)
      setError(null)
      return
    }
    setError(tournamentErrorMessage(result.error))
  }

  useEffect(() => {
    if (!tournamentId || tournamentStatus === 'done' || tournamentStatus === null) return
    const timer = window.setInterval(() => {
      void client.read({ id: tournamentId, ...(token ? { token } : {}) }).then((result) => {
        if (result.ok) {
          setTournament(result.tournament)
          setError(null)
          return
        }
        setError(tournamentErrorMessage(result.error))
      })
    }, pollMs)
    return () => window.clearInterval(timer)
  }, [client, pollMs, token, tournamentId, tournamentStatus])

  const create = async (input: TournamentDraft) => {
    setBusy(true)
    const player = loadOrCreatePlayer(storage, () => crypto.randomUUID())
    apply(await client.create({ ...input, playerId: player.id }))
    setBusy(false)
  }

  const register = async () => {
    if (!tournamentId) return
    setBusy(true)
    const player = loadOrCreatePlayer(storage, () => crypto.randomUUID())
    apply(await client.register({ id: tournamentId, playerId: player.id, displayName: player.displayName }))
    setBusy(false)
  }

  const start = async () => {
    if (!tournamentId || !token) {
      setError(tournamentErrorMessage('forbidden'))
      return
    }
    setBusy(true)
    apply(await client.start({ id: tournamentId, token }))
    setBusy(false)
  }

  const find = async (id: string) => {
    const trimmed = id.trim()
    if (!trimmed) return
    setBusy(true)
    apply(await client.read({ id: trimmed, ...(token ? { token } : {}) }))
    setBusy(false)
  }

  const arrive = async () => {
    if (!tournamentId || !token) return
    apply(await client.arrive({ id: tournamentId, token }))
  }

  return { tournament, error, busy, create, register, start, find, arrive }
}
