import { renderHook, act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initialGameState } from '../gameReducer'
import { useAIManager } from '../useAIManager'
import type { AiProgress, GameAction, GameState } from '../../types/chess'

const mocks = vi.hoisted(() => ({ computeBestMoveProgress: vi.fn() }))

vi.mock('../../engine/ai', () => ({
  computeBestMoveProgress: mocks.computeBestMoveProgress,
}))

const progressAt = (depth: number, bestMove: AiProgress['bestMove']): AiProgress => ({
  source: 'search',
  depth,
  maxDepth: 3,
  scoreCp: 42,
  pv: bestMove ? [bestMove] : [],
  elapsedMs: depth * 100,
  timeBudgetMs: 3000,
  bestMove,
})

function pvAiBlackToMove(): GameState {
  return {
    ...initialGameState,
    currentPlayer: 'black',
    mode: 'pvai',
    aiSettings: { aiPlays: 'black', depth: 3, moveTimeMs: 1000 },
  }
}

const actions = (dispatch: ReturnType<typeof vi.fn>): GameAction[] =>
  (dispatch.mock.calls as [GameAction][]).map(([a]) => a)

const flush = () => act(async () => {
  await vi.runAllTimersAsync()
})

describe('useAIManager - napredek iskanja (issue #14)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mocks.computeBestMoveProgress.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('ob vsakem yieldu objavi SET_AI_PROGRESS in na koncu izvede potezo', async () => {
    mocks.computeBestMoveProgress.mockImplementation(async function* () {
      yield progressAt(1, { from: 'e7', to: 'e5' })
      yield progressAt(2, { from: 'e7', to: 'e5' })
      yield progressAt(3, { from: 'e7', to: 'e5' })
    })

    const dispatch = vi.fn()
    renderHook(() => useAIManager(pvAiBlackToMove(), dispatch))
    await flush()

    const progressDispatches = actions(dispatch)
      .filter((a): a is Extract<GameAction, { type: 'SET_AI_PROGRESS' }> => a.type === 'SET_AI_PROGRESS')
    expect(progressDispatches.map((a) => a.progress?.depth)).toEqual([1, 2, 3])

    const thinking = actions(dispatch)
      .filter((a): a is Extract<GameAction, { type: 'SET_AI_THINKING' }> => a.type === 'SET_AI_THINKING')
    expect(thinking.map((a) => a.value)).toEqual([true, false])

    const moves = actions(dispatch).filter((a) => a.type === 'AI_MOVE')
    expect(moves).toHaveLength(1)
    expect(moves[0]).toMatchObject({ type: 'AI_MOVE', move: { from: 'e7', to: 'e5' } })
    expect(actions(dispatch).filter((a) => a.type === 'SELECT_SQUARE')).toHaveLength(0)
  })

  it('zadnji dispatch je SET_AI_THINKING(false), ki počisti napredek', async () => {
    mocks.computeBestMoveProgress.mockImplementation(async function* () {
      yield progressAt(1, { from: 'e7', to: 'e5' })
      await new Promise(resolve => setTimeout(resolve, 30))
    })

    const dispatch = vi.fn()
    renderHook(() => useAIManager(pvAiBlackToMove(), dispatch))
    await flush()

    expect(actions(dispatch).at(-1)).toMatchObject({ type: 'SET_AI_THINKING', value: false })
  })

  it('bumpAiVersion med iskanjem prekine iteracijo brez izvedene poteze', async () => {
    mocks.computeBestMoveProgress.mockImplementation(async function* () {
      yield progressAt(1, null)
      await new Promise((resolve) => setTimeout(resolve, 20))
      yield progressAt(2, { from: 'e7', to: 'e5' })
    })

    const dispatch = vi.fn()
    const { result } = renderHook(() => useAIManager(pvAiBlackToMove(), dispatch))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5)
      expect(actions(dispatch).at(-1)).toMatchObject({ type: 'SET_AI_PROGRESS', progress: { depth: 1 } })
      result.current.bumpAiVersion()
      await vi.runAllTimersAsync()
    })

    expect(actions(dispatch).filter((a) => a.type === 'AI_MOVE')).toHaveLength(0)
  })

  it('ob preklicu med iskanjem (npr. Undo) pošlje SET_AI_THINKING(false), da indikator ne obvisi', async () => {
    let release: () => void = () => {}
    mocks.computeBestMoveProgress.mockImplementation(async function* () {
      yield progressAt(1, { from: 'e7', to: 'e5' })
      await new Promise<void>((resolve) => { release = resolve })
      yield progressAt(2, { from: 'e7', to: 'e5' })
    })

    const dispatch = vi.fn()
    const { result } = renderHook(() => useAIManager(pvAiBlackToMove(), dispatch))
    await flush()

    const before = actions(dispatch).filter((a) => a.type === 'SET_AI_THINKING')
    expect(before[before.length - 1]).toMatchObject({ value: true })

    await act(async () => {
      result.current.bumpAiVersion()
      release()
      await vi.runAllTimersAsync()
    })

    const thinking = actions(dispatch).filter((a) => a.type === 'SET_AI_THINKING')
    expect(thinking[thinking.length - 1]).toMatchObject({ value: false })
    expect(actions(dispatch).filter((a) => a.type === 'AI_MOVE')).toHaveLength(0)
  })

  it('v pvp načinu ne zažene iskanja', async () => {
    const dispatch = vi.fn()
    renderHook(() => useAIManager({ ...initialGameState, mode: 'pvp' }, dispatch))
    await flush()

    expect(mocks.computeBestMoveProgress).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('pred izvedbo poteze odda nit, da okno za premove ni preskočeno', async () => {
    const order: string[] = []
    mocks.computeBestMoveProgress.mockImplementation(async function* () {
      yield progressAt(1, { from: 'e7', to: 'e5' })
      order.push('progress')
    })

    const dispatch = vi.fn((action: GameAction) => {
      if (action.type === 'AI_MOVE') order.push('make-move')
    })
    renderHook(() => useAIManager(pvAiBlackToMove(), dispatch))
    // Makroopravilo, ki ponazarja klik premove med razmišljanjem AI.
    setTimeout(() => order.push('premove-click'), 0)
    await flush()

    expect(order).toEqual(['progress', 'premove-click', 'make-move'])
  })

  it('preklic takoj po zahtevi (pred iskanjem) prepreči iskanje in potezo', async () => {
    mocks.computeBestMoveProgress.mockImplementation(async function* () {
      yield progressAt(1, { from: 'e7', to: 'e5' })
    })

    const dispatch = vi.fn()
    const { result } = renderHook(() => useAIManager(pvAiBlackToMove(), dispatch))
    act(() => {
      result.current.bumpAiVersion()
    })
    await flush()

    expect(mocks.computeBestMoveProgress).not.toHaveBeenCalled()
    expect(actions(dispatch).filter((a) => a.type === 'AI_MOVE')).toHaveLength(0)
  })

  it('preklic v oknu po iskanju (pred odigrano potezo) prepreči izvedbo', async () => {
    mocks.computeBestMoveProgress.mockImplementation(async function* () {
      yield progressAt(1, { from: 'e7', to: 'e5' })
    })

    const dispatch = vi.fn()
    const { result } = renderHook(() => useAIManager(pvAiBlackToMove(), dispatch))
    // Preklic kmalu po zahtevi: poteče v oknu med koncem iskanja in odigrano potezo.
    setTimeout(() => result.current.bumpAiVersion(), 0)
    await flush()

    expect(actions(dispatch).filter((a) => a.type === 'AI_MOVE')).toHaveLength(0)
  })
})
