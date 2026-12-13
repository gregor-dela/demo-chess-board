import React from 'react'
import { renderHook, render, screen, fireEvent, act } from '@testing-library/react'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { useGameState } from '../useGameState'
import { useAIManager } from '../useAIManager'
import { initialGameState } from '../gameReducer'
import ChessGame from '../../components/ChessGame'
import type { AiProgress, GameState } from '../../types/chess'

const clientMocks = vi.hoisted(() => ({
  computeBestMoveProgressAsync: vi.fn(),
}))

vi.mock('../../engine/aiClient', () => ({
  computeBestMoveProgressAsync: clientMocks.computeBestMoveProgressAsync,
  resetAIClient: vi.fn(),
}))

const progressAt = (depth: number, bestMove: AiProgress['bestMove']): AiProgress => ({
  source: 'search',
  depth,
  maxDepth: 3,
  scoreCp: 25,
  pv: bestMove ? [bestMove] : [],
  elapsedMs: 100,
  timeBudgetMs: 1200,
  bestMove,
})

function pvAiBlackState(): GameState {
  return {
    ...initialGameState,
    currentPlayer: 'black',
    mode: 'pvai',
    aiSettings: { aiPlays: 'black', depth: 2, moveTimeMs: 1200, style: 'balanced' },
  }
}

function useHarness(init: GameState) {
  const { gameState, dispatch } = useGameState(init)
  const ai = useAIManager(gameState, dispatch)
  return { gameState, dispatch, ...ai }
}

describe('useAIManager failure handling and retry', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clientMocks.computeBestMoveProgressAsync.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const drainTimersTwice = async () => {
    await act(async () => {
      await vi.runAllTimersAsync()
    })
    await act(async () => {
      await vi.runAllTimersAsync()
    })
  }

  it('failed turn waits for retry after a rejected iterator', async () => {
    clientMocks.computeBestMoveProgressAsync.mockImplementation(() => ({
      [Symbol.asyncIterator]() {
        return {
          async next() {
            throw new Error('search crashed')
          },
        }
      },
    }))

    const { result } = renderHook(() => useHarness(pvAiBlackState()))
    await drainTimersTwice()

    expect(clientMocks.computeBestMoveProgressAsync).toHaveBeenCalledTimes(1)
    expect(result.current.gameState.aiThinking).toBe(false)
    expect(result.current.gameState.aiProgress).toBeNull()
    expect(result.current.gameState.aiError).toBe('AI could not finish this turn.')
    expect(result.current.gameState.moveHistory).toHaveLength(0)
  })

  it('failed turn waits for retry after synchronous worker construction failure', async () => {
    clientMocks.computeBestMoveProgressAsync.mockImplementation(() => {
      throw new Error('worker construction failed')
    })

    const { result } = renderHook(() => useHarness(pvAiBlackState()))
    await drainTimersTwice()

    expect(clientMocks.computeBestMoveProgressAsync).toHaveBeenCalledTimes(1)
    expect(result.current.gameState.aiThinking).toBe(false)
    expect(result.current.gameState.aiProgress).toBeNull()
    expect(result.current.gameState.aiError).toBe('AI could not finish this turn.')
    expect(result.current.gameState.moveHistory).toHaveLength(0)
  })

  it('failed turn waits for retry after an empty completion with no bestMove', async () => {
    clientMocks.computeBestMoveProgressAsync.mockImplementation(() => ({
      [Symbol.asyncIterator]() {
        return {
          async next() {
            return { done: true as const, value: undefined }
          },
        }
      },
    }))

    const { result } = renderHook(() => useHarness(pvAiBlackState()))
    await drainTimersTwice()

    expect(clientMocks.computeBestMoveProgressAsync).toHaveBeenCalledTimes(1)
    expect(result.current.gameState.aiThinking).toBe(false)
    expect(result.current.gameState.aiProgress).toBeNull()
    expect(result.current.gameState.aiError).toBe('AI could not finish this turn.')
    expect(result.current.gameState.moveHistory).toHaveLength(0)
  })

  it('explicit retry starts exactly one new request and succeeds', async () => {
    let attempt = 0
    clientMocks.computeBestMoveProgressAsync.mockImplementation(async function* () {
      attempt += 1
      if (attempt === 1) {
        throw new Error('transient crash')
      }
      yield progressAt(1, { from: 'e7', to: 'e5' })
    })

    const { result } = renderHook(() => useHarness(pvAiBlackState()))
    await drainTimersTwice()

    expect(clientMocks.computeBestMoveProgressAsync).toHaveBeenCalledTimes(1)
    expect(result.current.gameState.aiError).toBe('AI could not finish this turn.')

    act(() => {
      result.current.dispatch({ type: 'RETRY_AI' })
    })
    await drainTimersTwice()

    expect(clientMocks.computeBestMoveProgressAsync).toHaveBeenCalledTimes(2)
    expect(result.current.gameState.aiError).toBeNull()
    expect(result.current.gameState.aiThinking).toBe(false)
    expect(result.current.gameState.moveHistory).toHaveLength(1)
  })

  it('Retry AI move button in ChessGame starts one request, ignores stale failures, and completes move', async () => {
    let attempt = 0
    let rejectFirst: ((err: Error) => void) | null = null
    clientMocks.computeBestMoveProgressAsync.mockImplementation(async function* () {
      attempt += 1
      if (attempt === 1) {
        await new Promise<void>((_, reject) => {
          rejectFirst = reject
        })
      }
      yield progressAt(1, { from: 'e7', to: 'e5' })
    })

    render(React.createElement(ChessGame, { initialState: pvAiBlackState() }))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(clientMocks.computeBestMoveProgressAsync).toHaveBeenCalledTimes(1)

    await act(async () => {
      rejectFirst?.(new Error('first attempt failed'))
      await vi.runAllTimersAsync()
    })
    await act(async () => {
      await vi.runAllTimersAsync()
    })

    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent('AI could not finish this turn.')
    expect(clientMocks.computeBestMoveProgressAsync).toHaveBeenCalledTimes(1)

    const retryBtn = screen.getByRole('button', { name: 'Retry AI move' })
    fireEvent.click(retryBtn)
    await drainTimersTwice()

    expect(clientMocks.computeBestMoveProgressAsync).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('e5')).toBeInTheDocument()
  })

  it('blocks automatic start while a promotion is pending', async () => {
    clientMocks.computeBestMoveProgressAsync.mockImplementation(async function* () {
      yield progressAt(1, { from: 'e7', to: 'e5' })
    })

    const stateWithPendingPromotion: GameState = {
      ...pvAiBlackState(),
      pendingPromotion: { from: 'a7', to: 'a8', color: 'white' },
    }
    renderHook(() => useHarness(stateWithPendingPromotion))
    await drainTimersTwice()

    expect(clientMocks.computeBestMoveProgressAsync).not.toHaveBeenCalled()
  })

  it('cancels a silent request immediately via AbortSignal on settings change, reset, mode toggle, and unmount', async () => {
    const signals: Array<AbortSignal | undefined> = []
    clientMocks.computeBestMoveProgressAsync.mockImplementation(async function* (
      _state: GameState,
      _depth: number,
      _time: number,
      signal?: AbortSignal
    ) {
      signals.push(signal)
      await new Promise<void>((resolve) => {
        if (signal?.aborted) {
          resolve()
          return
        }
        signal?.addEventListener('abort', () => resolve(), { once: true })
      })
      if (signal?.aborted) return
      yield progressAt(1, { from: 'e7', to: 'e5' })
    })

    const { result, unmount } = renderHook(() => useHarness(pvAiBlackState()))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(signals).toHaveLength(1)
    expect(signals[0]?.aborted).toBe(false)

    // Settings change aborts silent request and starts a new one
    act(() => {
      result.current.dispatch({ type: 'SET_AI_SETTINGS', settings: { depth: 4 } })
    })
    expect(signals[0]?.aborted).toBe(true)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(signals).toHaveLength(2)
    expect(signals[1]?.aborted).toBe(false)

    // Cosmetic orientation change does NOT abort or restart
    act(() => {
      result.current.dispatch({ type: 'TOGGLE_ORIENTATION' })
    })
    expect(signals[1]?.aborted).toBe(false)
    expect(signals).toHaveLength(2)

    // Mode toggle aborts without starting a new request in PvP
    act(() => {
      result.current.dispatch({ type: 'TOGGLE_MODE' })
    })
    expect(signals[1]?.aborted).toBe(true)

    // Switch back to PvAI and verify unmount aborts
    act(() => {
      result.current.dispatch({ type: 'TOGGLE_MODE' })
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(signals).toHaveLength(3)
    expect(signals[2]?.aborted).toBe(false)

    unmount()
    expect(signals[2]?.aborted).toBe(true)
  })

  it('Strict Mode double-mount leaves one live request and commits one move', async () => {
    const signals: Array<AbortSignal | undefined> = []
    clientMocks.computeBestMoveProgressAsync.mockImplementation(async function* (
      _state: GameState,
      _depth: number,
      _time: number,
      signal?: AbortSignal
    ) {
      signals.push(signal)
      await new Promise((resolve) => setTimeout(resolve, 10))
      if (signal?.aborted) return
      yield progressAt(1, { from: 'e7', to: 'e5' })
    })

    render(
      React.createElement(
        React.StrictMode,
        null,
        React.createElement(ChessGame, { initialState: pvAiBlackState() })
      )
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5)
    })
    // Strict Mode setup/cleanup/setup leaves exactly one live in-flight request
    expect(signals).toHaveLength(1)
    expect(signals[0]?.aborted).toBe(false)

    await drainTimersTwice()

    expect(signals).toHaveLength(1)
    expect(screen.getByText('e5')).toBeInTheDocument()
  })

  it('successful AI move followed by a legal premove starts one fresh search on the new board', async () => {
    const startedBoards: GameState[] = []
    clientMocks.computeBestMoveProgressAsync.mockImplementation(async function* (
      state: GameState,
      _depth: number,
      _time: number,
      signal?: AbortSignal
    ) {
      startedBoards.push(state)
      if (signal?.aborted) return
      if (startedBoards.length === 1) {
        yield progressAt(1, { from: 'e7', to: 'e5' })
      } else {
        yield progressAt(1, { from: 'd7', to: 'd6' })
      }
    })

    const initialWithPremove: GameState = {
      ...pvAiBlackState(),
      premove: { from: 'e2', to: 'e4', pieceType: 'pawn', color: 'white' },
      premoveNotice: 'set',
    }
    const { result } = renderHook(() => useHarness(initialWithPremove))
    await drainTimersTwice()

    // 1st AI move (e5) + auto premove (e4) -> AI's turn again -> 2nd AI move (d6)
    expect(startedBoards).toHaveLength(2)
    expect(result.current.gameState.moveHistory.map((m) => m.notation)).toEqual(['e5', 'e4', 'd6'])
  })
})
