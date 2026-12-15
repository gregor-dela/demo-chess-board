import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { initialGameState } from '../gameReducer'
import type { RoomClient } from '../../rooms/client'
import type { RoomResponse, RoomView } from '../../rooms/types'
import { useRoomSession } from '../useRoomSession'
import { createAnonymousPlayer, renamePlayer, savePlayer, PLAYER_SESSION_KEY } from '../../utils/playerIdentity'

function view(overrides: Partial<RoomView> = {}): RoomView {
  return {
    code: 'abc234',
    status: 'playing',
    revision: 0,
    you: 'white',
    seats: { white: true, black: true },
    currentPlayer: 'white',
    gameStatus: 'active',
    board: initialGameState.board,
    castlingRights: initialGameState.castlingRights,
    enPassantTarget: null,
    halfMoveClock: 0,
    moves: [],
    clocks: { whiteMs: 60_000, blackMs: 60_000, turnStartedAt: 0 },
    resultReason: null,
    ...overrides,
  }
}

function storage() {
  const saved = new Map<string, string>()
  return {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => { saved.set(key, value) },
    removeItem: (key: string) => { saved.delete(key) },
  }
}

function client(partial: Partial<RoomClient>): RoomClient {
  return {
    create: vi.fn(),
    join: vi.fn(),
    read: vi.fn(),
    move: vi.fn(),
    ...partial,
  }
}

const options = {
  href: 'http://localhost:3000/',
  origin: 'http://localhost:3000',
  storage: storage(),
  now: () => 1_000,
  pollMs: 1_000_000,
  tickMs: 1_000_000,
}

describe('useRoomSession', () => {
  it('creates a room and takes the next seat', async () => {
    const api = client({
      create: vi.fn(async () => ({ ok: true, outcome: 'created', pin: '372159', view: view({ status: 'waiting', you: null, seats: { white: false, black: false } }) } as RoomResponse)),
      join: vi.fn(async () => ({ ok: true, outcome: 'joined', view: view({ status: 'waiting', seats: { white: true, black: false } }) } as RoomResponse)),
    })
    const memory = storage()
    const { result } = renderHook(() => useRoomSession({ ...options, storage: memory, client: api }))
    await act(async () => { await result.current.create() })
    expect(result.current.shareUrl).toBe('http://localhost:3000/game/abc234?pin=372159')
    await act(async () => { await result.current.takeSeat() })
    expect(result.current.view?.you).toBe('white')
    expect(result.current.phase).toBe('match')
  })

  it('joins from a link, polls, and submits the current revision', async () => {
    let clock = 1_000
    const playing = view()
    const api = client({
      join: vi.fn(async () => ({ ok: true, outcome: 'joined', view: playing } as RoomResponse)),
      read: vi.fn(async () => ({ ok: true, outcome: 'unchanged', view: { ...playing, revision: 4 } } as RoomResponse)),
      move: vi.fn(async () => ({ ok: true, outcome: 'accepted', view: { ...playing, revision: 1, currentPlayer: 'black' } } as RoomResponse)),
    })
    const memory = storage()
    const now = () => clock
    const { result } = renderHook(() => useRoomSession({
      ...options,
      storage: memory,
      client: api,
      href: 'http://localhost:3000/game/abc234?pin=372159',
      pollMs: 20,
      tickMs: 20,
      now,
    }))
    await waitFor(() => expect(result.current.view?.revision).toBe(4))
    clock = 2_000
    await waitFor(() => expect(result.current.clockNow).toBe(2_000))
    await act(async () => { await result.current.sendMove({ from: 'e2', to: 'e4' }) })
    expect(api.move).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: 4, from: 'e2', to: 'e4' }))
  })

  it('shows the latest board when a move is rejected', async () => {
    const playing = view()
    const api = client({
      join: vi.fn(async () => ({ ok: true, outcome: 'joined', view: playing } as RoomResponse)),
      move: vi.fn(async () => ({ ok: false, error: 'conflict', view: view({ revision: 5 }) } as RoomResponse)),
      read: vi.fn(async () => ({ ok: true, outcome: 'unchanged', view: playing } as RoomResponse)),
    })
    const memory = storage()
    const { result } = renderHook(() => useRoomSession({
      ...options,
      storage: memory,
      client: api,
      href: 'http://localhost:3000/game/abc234?pin=372159',
    }))
    await waitFor(() => expect(result.current.phase).toBe('match'))
    await act(async () => { await result.current.sendMove({ from: 'e2', to: 'e4' }) })
    expect(result.current.view?.revision).toBe(5)
    expect(result.current.error).toBe('The board changed. The latest position is showing.')
  })

  it('reports a bad pin, a failed create, and a rejected move', async () => {
    const api = client({
      join: vi.fn(async () => ({ ok: false, error: 'bad_pin' } as RoomResponse)),
      create: vi.fn(async () => ({ ok: false, error: 'unavailable' } as RoomResponse)),
    })
    const memory = storage()
    const { result } = renderHook(() => useRoomSession({
      ...options,
      storage: memory,
      client: api,
      href: 'http://localhost:3000/game/abc234?pin=000000',
    }))
    await waitFor(() => expect(result.current.error).toBe('That pin does not match this room.'))
    expect(result.current.phase).toBe('pin')
    await act(async () => { await result.current.sendMove({ from: 'e2', to: 'e4' }) })
    expect(api.move).not.toHaveBeenCalled()

    const lobby = client({
      create: vi.fn(async () => ({ ok: true, outcome: 'joined', view: view() } as RoomResponse)),
      move: vi.fn(async () => ({ ok: false, error: 'conflict', view: view({ revision: 2 }) } as RoomResponse)),
      join: vi.fn(async () => ({ ok: false, error: 'full' } as RoomResponse)),
    })
    const seatedMemory = storage()
    const seated = renderHook(() => useRoomSession({ ...options, storage: seatedMemory, client: lobby }))
    await act(async () => { await seated.result.current.create() })
    expect(seated.result.current.error).toBe('The room request was not valid.')
    lobby.create = vi.fn(async () => ({ ok: true, outcome: 'created', pin: '372159', view: view() } as RoomResponse))
    await act(async () => { await seated.result.current.create() })
    await act(async () => { await seated.result.current.takeSeat() })
    expect(seated.result.current.error).toBe('Both seats are already taken.')
    expect(seated.result.current.phase).toBe('invite')
  })

  it('submits a typed pin and ignores a late join after unmount', async () => {
    let resolveJoin: (value: RoomResponse) => void = () => {}
    const api = client({
      join: vi.fn(() => new Promise<RoomResponse>((resolve) => { resolveJoin = resolve })),
    })
    const firstMemory = storage()
    const first = renderHook(() => useRoomSession({
      ...options,
      storage: firstMemory,
      client: api,
      href: 'http://localhost:3000/game/abc234?pin=372159',
    }))
    first.unmount()
    await act(async () => { resolveJoin({ ok: true, outcome: 'joined', view: view() }) })

    const retry = client({
      join: vi.fn(async () => ({ ok: true, outcome: 'joined', view: view() } as RoomResponse)),
    })
    const secondMemory = storage()
    const second = renderHook(() => useRoomSession({
      ...options,
      storage: secondMemory,
      client: retry,
      href: 'http://localhost:3000/game/abc234',
    }))
    await waitFor(() => expect(second.result.current.phase).toBe('pin'))
    await act(async () => { await second.result.current.submitPin('372159') })
    expect(retry.join).toHaveBeenCalledWith({ code: 'abc234', pin: '372159', playerId: expect.any(String) })
    const saved = JSON.parse(secondMemory.getItem(PLAYER_SESSION_KEY) ?? '{}') as { id?: string }
    expect(retry.join).toHaveBeenCalledWith(expect.objectContaining({ playerId: saved.id }))
    expect(second.result.current.phase).toBe('match')
  })

  it('joins a room as the saved guest', async () => {
    const named = renamePlayer(createAnonymousPlayer('00000000-0000-4000-8000-00000000000a'), 'Ada')
    if (!named) throw new Error('fixture')
    const memory = storage()
    savePlayer(memory, named)
    const api = client({
      join: vi.fn(async () => ({ ok: true, outcome: 'joined', view: view() } as RoomResponse)),
    })
    const { result } = renderHook(() => useRoomSession({
      ...options,
      storage: memory,
      client: api,
      href: 'http://localhost:3000/game/abc234?pin=372159',
    }))
    await waitFor(() => expect(result.current.phase).toBe('match'))
    expect(api.join).toHaveBeenCalledWith({ code: 'abc234', pin: '372159', playerId: named.id })
    await act(async () => { await result.current.open('abc234', '654321') })
    expect(api.join).toHaveBeenCalledWith({ code: 'abc234', pin: '654321', playerId: named.id })
    expect(result.current.phase).toBe('match')
  })
})
