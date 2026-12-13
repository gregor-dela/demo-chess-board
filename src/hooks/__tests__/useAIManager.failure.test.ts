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
})
