import { useEffect, useMemo, useState } from 'react'
import type { PromotionPiece, Square } from '../types/chess'
import { createFetchRoomClient, type RoomClient } from '../rooms/client'
import { roomErrorMessage } from '../rooms/messages'
import { parseRoomRoute, roomShareUrl } from '../rooms/route'
import { loadOrCreatePlayer, type PlayerStorage } from '../utils/playerIdentity'
import type { RoomView } from '../rooms/types'
import type { RoomPhase } from '../components/RoomPanel'

const defaultClient = createFetchRoomClient()

interface RoomSessionOptions {
  client?: RoomClient
  href?: string
  origin?: string
  storage?: PlayerStorage
  now?: () => number
  pollMs?: number
  tickMs?: number
}

function isOver(status: RoomView['status']): boolean {
  return status === 'white_wins' || status === 'black_wins' || status === 'draw'
}

export function useRoomSession(options: RoomSessionOptions = {}) {
  const client = options.client ?? defaultClient
  const href = options.href ?? window.location.href
  const origin = options.origin ?? window.location.origin
  const storage = options.storage ?? window.localStorage
  const now = options.now ?? Date.now
  const pollMs = options.pollMs ?? 1000
  const tickMs = options.tickMs ?? 250
  const playerId = useMemo(() => loadOrCreatePlayer(storage, () => crypto.randomUUID()).id, [storage])
  const route = useMemo(() => parseRoomRoute(href), [href])

  const [phase, setPhase] = useState<RoomPhase>(route?.pin ? 'joining' : route ? 'pin' : 'lobby')
  const [view, setView] = useState<RoomView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [shareUrl, setShareUrl] = useState<string | null>(null)
  const [pin, setPin] = useState<string | null>(route?.pin ?? null)
  const [roomCode, setRoomCode] = useState<string | null>(route?.code ?? null)
  const [clockNow, setClockNow] = useState(() => now())

  useEffect(() => {
    if (!route?.pin) return
    let cancelled = false
    setPhase('joining')
    void client.join({ code: route.code, pin: route.pin, playerId }).then((result) => {
      if (cancelled) return
      if (result.ok) {
        setView(result.view)
        setShareUrl(roomShareUrl(origin, route.code, route.pin ?? ''))
        setPin(route.pin)
        setRoomCode(route.code)
        setPhase('match')
        setError(null)
        return
      }
      setPhase('pin')
      setError(roomErrorMessage(result.error))
    })
    return () => {
      cancelled = true
    }
  }, [route, client, origin, playerId])

  useEffect(() => {
    if (phase !== 'match' || !view || isOver(view.status)) return
    const code = view.code
    const timer = setInterval(() => {
      void client.read({ code, playerId }).then((result) => {
        if (result.ok) {
          setView(result.view)
          return
        }
        setError(roomErrorMessage(result.error))
      })
    }, pollMs)
    return () => clearInterval(timer)
  }, [phase, view, client, playerId, pollMs])

  useEffect(() => {
    if (phase !== 'match' || view?.status !== 'playing') return
    const timer = setInterval(() => setClockNow(now()), tickMs)
    return () => clearInterval(timer)
  }, [phase, view?.status, now, tickMs])

  const create = async () => {
    setPhase('creating')
    setError(null)
    const result = await client.create({})
    if (result.ok && result.outcome === 'created') {
      setShareUrl(roomShareUrl(origin, result.view.code, result.pin))
      setPin(result.pin)
      setRoomCode(result.view.code)
      setView(null)
      setPhase('invite')
      return
    }
    setPhase('lobby')
    setError(roomErrorMessage(result.ok ? 'bad_request' : result.error))
  }

  const joinSeat = async (code: string, nextPin: string, failure: RoomPhase) => {
    setPhase('joining')
    const result = await client.join({ code, pin: nextPin, playerId })
    if (result.ok) {
      setView(result.view)
      setShareUrl(roomShareUrl(origin, code, nextPin))
      setPin(nextPin)
      setRoomCode(code)
      setPhase('match')
      setError(null)
      return
    }
    setPhase(failure)
    setError(roomErrorMessage(result.error))
  }

  const takeSeat = async () => {
    if (!roomCode || !pin) return
    await joinSeat(roomCode, pin, 'invite')
  }

  const open = async (code: string, nextPin: string) => {
    await joinSeat(code, nextPin, 'lobby')
  }

  const submitPin = async (nextPin: string) => {
    if (!route) return
    setPhase('joining')
    const result = await client.join({ code: route.code, pin: nextPin, playerId })
    if (result.ok) {
      setView(result.view)
      setPin(nextPin)
      setShareUrl(roomShareUrl(origin, route.code, nextPin))
      setRoomCode(route.code)
      setPhase('match')
      setError(null)
      return
    }
    setPhase('pin')
    setError(roomErrorMessage(result.error))
  }

  const sendMove = async (move: { from: Square; to: Square; promotion?: PromotionPiece }) => {
    if (!view || phase !== 'match') return
    const result = await client.move({
      code: view.code,
      playerId,
      expectedRevision: view.revision,
      ...move,
    })
    if (result.ok) {
      setView(result.view)
      setError(null)
      return
    }
    if (result.view) setView(result.view)
    setError(roomErrorMessage(result.error))
  }

  return { phase, view, error, shareUrl, pin, clockNow, create, takeSeat, submitPin, sendMove, open }
}
