import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useTournament } from '../useTournament'
import { createFetchTournamentClient, type TournamentClient } from '../../tournaments/client'
import { handleTournamentHttp } from '../../tournaments/http'
import { TournamentDirector, type TournamentView } from '../../tournaments/director'
import { RoomService } from '../../rooms/service'
import { RoomStore } from '../../rooms/store'
import { createAnonymousPlayer, renamePlayer, savePlayer, type PlayerStorage } from '../../utils/playerIdentity'

function memory(): PlayerStorage {
  const saved = new Map<string, string>()
  return {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => { saved.set(key, value) },
    removeItem: (key) => { saved.delete(key) },
  }
}

function table(overrides: Partial<TournamentView> = {}): TournamentView {
  return {
    id: 'open1',
    name: 'Open Tournament',
    status: 'registration',
    format: 'round_robin',
    timeControl: 'bullet',
    capacity: 100,
    registered: 0,
    rounds: 0,
    currentRound: 0,
    standings: [],
    pairings: [],
    byes: [],
    you: {
      registered: false,
      color: null,
      opponentName: null,
      roomCode: null,
      pin: null,
      bye: false,
    },
    ...overrides,
  }
}

describe('useTournament', () => {
  it('registers the saved guest and refreshes a running table', async () => {
    vi.useFakeTimers()
    const storage = memory()
    const named = renamePlayer(createAnonymousPlayer('00000000-0000-4000-8000-00000000000a'), 'Ada')
    if (!named) throw new Error('fixture')
    savePlayer(storage, named)
    const running = table({
      status: 'running',
      rounds: 1,
      currentRound: 1,
      standings: [{ rank: 1, displayName: 'Ada', points: 0, buchholz: 0 }],
    })
    const api: TournamentClient = {
      create: vi.fn(async () => ({ ok: true as const, tournament: running, token: 'secret' })),
      register: vi.fn(async () => ({ ok: true as const, tournament: { ...running, you: { ...running.you, registered: true } } })),
      start: vi.fn(async () => ({ ok: false as const, error: 'bad_request' as const })),
      arrive: vi.fn(async () => ({ ok: true as const, tournament: running })),
      read: vi.fn(async () => ({
        ok: true as const,
        tournament: {
          ...running,
          standings: [{ rank: 1, displayName: 'Ada', points: 1, buchholz: 0 }],
        },
      })),
    }
    const { result } = renderHook(() => useTournament({ client: api, storage, pollMs: 1000 }))
    await act(async () => { await result.current.create({ format: 'round_robin', timeControl: 'bullet' }) })
    await act(async () => { await result.current.register() })
    expect(api.register).toHaveBeenCalledWith({ id: 'open1', playerId: named.id, displayName: 'Ada' })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(result.current.tournament?.standings[0]?.points).toBe(1)
    await act(async () => { await result.current.start() })
    expect(result.current.error).toBe('The tournament request was not valid.')
    vi.useRealTimers()
  })

  it('loads an existing tournament by id for a second guest', async () => {
    const storage = memory()
    const named = renamePlayer(createAnonymousPlayer('00000000-0000-4000-8000-00000000000b'), 'Bea')
    if (!named) throw new Error('fixture')
    savePlayer(storage, named)
    const api: TournamentClient = {
      create: vi.fn(),
      register: vi.fn(),
      start: vi.fn(),
      arrive: vi.fn(),
      read: vi.fn(async () => ({ ok: true as const, tournament: table({ registered: 1, standings: [{ rank: 1, displayName: 'Ada', points: 0, buchholz: 0 }] }) })),
    }
    const { result } = renderHook(() => useTournament({ client: api, storage, pollMs: 1000 }))
    await act(async () => { await result.current.find('  open1  ') })
    expect(api.read).toHaveBeenCalledWith({ id: 'open1' })
    expect(result.current.tournament?.id).toBe('open1')
    await act(async () => { await result.current.find('   ') })
    expect(api.read).toHaveBeenCalledTimes(1)
  })

  it('reaches the director through fetch and reports an offline server', async () => {
    const rooms = new RoomService(new RoomStore(), { pin: () => '123456', code: () => 'abc234' })
    const director = new TournamentDirector(rooms, () => 'open1')
    const client = createFetchTournamentClient(async (input, init) => {
      const result = await handleTournamentHttp({
        method: init?.method,
        url: String(input),
        body: init?.body ? JSON.parse(String(init.body)) as unknown : undefined,
      }, director, 1_000)
      return new Response(JSON.stringify(result.body), { status: result.status })
    })
    const created = await client.create({ format: 'round_robin', timeControl: 'blitz', playerId: '00000000-0000-4000-8000-00000000000a' })
    expect(created.ok && created.tournament.name).toBe('Open Tournament')

    const offline = createFetchTournamentClient(() => Promise.reject(new Error('down')))
    expect(await offline.create({ format: 'round_robin', timeControl: 'blitz', playerId: '00000000-0000-4000-8000-00000000000a' })).toEqual({ ok: false, error: 'offline' })
    const broken = createFetchTournamentClient(async () => new Response('nope', { status: 200 }))
    expect(await broken.read({ id: 'open1' })).toEqual({
      ok: false,
      error: 'bad_request',
    })
    const empty = createFetchTournamentClient(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
    expect(await empty.create({ format: 'swiss', timeControl: 'rapid', rounds: 5, playerId: '00000000-0000-4000-8000-00000000000a' })).toEqual({ ok: false, error: 'bad_request' })
  })
})
