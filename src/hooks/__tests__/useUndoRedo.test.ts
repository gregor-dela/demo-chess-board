import { renderHook, act, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { useGameState } from '../useGameState'
import { usePieceHandlers } from '../usePieceHandlers'
import { useUndoRedo } from '../useUndoRedo'
import { initialGameState } from '../gameReducer'
import type { Square } from '../../types/chess'

const useHarness = () => {
  const { gameState, dispatch } = useGameState()
  const { undoMove, redoMove, canUndo, canRedo } = useUndoRedo(gameState, dispatch, () => {})
  const { handleSquareClick, handlePieceDrop } = usePieceHandlers(dispatch)
  return { gameState, undoMove, redoMove, canUndo, canRedo, handleSquareClick, handlePieceDrop }
}

const usePvAiHarness = () => {
  const init = {
    ...initialGameState,
    mode: 'pvai' as const,
    aiSettings: { aiPlays: 'black' as const, depth: 2, moveTimeMs: 100 },
  }
  const { gameState, dispatch } = useGameState(init)
  const { undoMove, redoMove, canUndo, canRedo } = useUndoRedo(gameState, dispatch, () => {})
  const { handleSquareClick, handlePieceDrop } = usePieceHandlers(dispatch)
  return { gameState, dispatch, undoMove, redoMove, canUndo, canRedo, handleSquareClick, handlePieceDrop }
}

type Harness = ReturnType<typeof useHarness>

const playMove = (
  result: { current: Pick<Harness, 'handleSquareClick' | 'handlePieceDrop'> },
  from: Square,
  to: Square
) => {
  act(() => {
    result.current.handleSquareClick(from)
    result.current.handlePieceDrop(from, to)
  })
}

describe('useUndoRedo', () => {
  it('canUndo/canRedo odražata zgodovino potez', () => {
    const { result } = renderHook(() => useHarness())

    expect(result.current.canUndo).toBe(false)
    expect(result.current.canRedo).toBe(false)

    playMove(result, 'e2', 'e4')
    expect(result.current.canUndo).toBe(true)
    expect(result.current.canRedo).toBe(false)

    act(() => result.current.undoMove())
    expect(result.current.canUndo).toBe(false)
    expect(result.current.canRedo).toBe(true)

    act(() => result.current.redoMove())
    expect(result.current.canUndo).toBe(true)
    expect(result.current.canRedo).toBe(false)
  })

  it('Ctrl+Z izvede undo, Ctrl+Y pa redo prek poslušalca tipkovnice', () => {
    const { result, unmount } = renderHook(() => useHarness())

    playMove(result, 'e2', 'e4')

    act(() => {
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    })
    expect(result.current.gameState.moveHistory).toHaveLength(0)

    act(() => {
      fireEvent.keyDown(window, { key: 'y', ctrlKey: true })
    })
    expect(result.current.gameState.moveHistory).toHaveLength(1)

    unmount()
  })

  it('poslušalec tipkovnice se odstrani ob unmount (brez napak)', () => {
    const { unmount } = renderHook(() => useHarness())

    unmount()

    expect(() => fireEvent.keyDown(window, { key: 'z', ctrlKey: true })).not.toThrow()
  })

  it('v pvai Undo po potezi AI odstrani obe potezi in vrne človeka na vrsto', () => {
    const { result } = renderHook(() => usePvAiHarness())

    playMove(result, 'e2', 'e4') // človek (beli)
    act(() => {
      result.current.dispatch({
        type: 'AI_MOVE',
        revision: result.current.gameState.aiRevision,
        move: { from: 'e7', to: 'e5' },
        timestamp: new Date('2026-12-13T12:00:00.000Z'),
      })
    }) // AI (črni)
    expect(result.current.gameState.moveHistory).toHaveLength(2)
    expect(result.current.gameState.currentPlayer).toBe('white')

    act(() => result.current.undoMove())

    expect(result.current.gameState.moveHistory).toHaveLength(0)
    expect(result.current.gameState.currentPlayer).toBe('white')
  })

  it('ne prekliče aktivne AI poteze ob onemogočeni bližnjici za undo/redo', () => {
    const bumpAiVersion = vi.fn()
    const { unmount } = renderHook(() => {
      const { gameState, dispatch } = useGameState({
        ...initialGameState,
        mode: 'pvai',
        currentPlayer: 'black',
        aiSettings: { aiPlays: 'black', depth: 2, moveTimeMs: 100 },
      })
      return useUndoRedo(gameState, dispatch, bumpAiVersion)
    })

    act(() => {
      fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
      fireEvent.keyDown(window, { key: 'y', ctrlKey: true })
    })

    expect(bumpAiVersion).not.toHaveBeenCalled()
    unmount()
  })

  it('redo restores the original AI reply atomically without triggering a replacement search', () => {
    const { result } = renderHook(() => usePvAiHarness())

    playMove(result, 'e2', 'e4')
    act(() => {
      result.current.dispatch({
        type: 'AI_MOVE',
        revision: result.current.gameState.aiRevision,
        move: { from: 'e7', to: 'e5' },
        timestamp: new Date('2026-12-13T12:00:00.000Z'),
      })
    })
    const before = result.current.gameState

    act(() => result.current.undoMove())
    expect(result.current.gameState.moveHistory).toHaveLength(0)
    expect(result.current.gameState.currentPlayer).toBe('white')

    act(() => result.current.redoMove())
    const after = result.current.gameState
    expect(after.moveHistory).toEqual(before.moveHistory)
    expect(after.board).toEqual(before.board)
    expect(after.currentPlayer).toBe('white')
    expect(after.redoHistory).toHaveLength(0)
    expect(after.positionCounts).toEqual(before.positionCounts)
    expect(after.halfMoveClock).toBe(before.halfMoveClock)
    expect(after.gameStatus).toBe(before.gameStatus)
    expect(after.castlingRights).toEqual(before.castlingRights)
    expect(after.enPassantTarget).toBe(before.enPassantTarget)
  })

  it('handles single human ply undo before AI reply, multiple undo groups, AI as White, and new branch clearing both stacks', () => {
    // Single human ply undone before AI replied
    const { result } = renderHook(() => usePvAiHarness())
    playMove(result, 'e2', 'e4')
    expect(result.current.gameState.moveHistory).toHaveLength(1)
    act(() => result.current.undoMove())
    expect(result.current.gameState.moveHistory).toHaveLength(0)
    expect(result.current.gameState.redoGroups).toEqual([1])
    act(() => result.current.redoMove())
    expect(result.current.gameState.moveHistory.map((m) => m.notation)).toEqual(['e4'])
    expect(result.current.gameState.redoGroups).toEqual([])

    // Multiple undo groups (pair + pair)
    act(() => {
      result.current.dispatch({
        type: 'AI_MOVE',
        revision: result.current.gameState.aiRevision,
        move: { from: 'e7', to: 'e5' },
        timestamp: new Date('2026-12-13T12:00:00.000Z'),
      })
    })
    playMove(result, 'g1', 'f3')
    act(() => {
      result.current.dispatch({
        type: 'AI_MOVE',
        revision: result.current.gameState.aiRevision,
        move: { from: 'b8', to: 'c6' },
        timestamp: new Date('2026-12-13T12:00:00.000Z'),
      })
    })
    expect(result.current.gameState.moveHistory.map((m) => m.notation)).toEqual(['e4', 'e5', 'Nf3', 'Nc6'])

    act(() => result.current.undoMove())
    expect(result.current.gameState.moveHistory.map((m) => m.notation)).toEqual(['e4', 'e5'])
    expect(result.current.gameState.redoGroups).toEqual([2])

    act(() => result.current.undoMove())
    expect(result.current.gameState.moveHistory).toEqual([])
    expect(result.current.gameState.redoGroups).toEqual([2, 2])

    // Redo restores first pair, then new branch clears both redoHistory and redoGroups
    act(() => result.current.redoMove())
    expect(result.current.gameState.moveHistory.map((m) => m.notation)).toEqual(['e4', 'e5'])
    expect(result.current.gameState.redoGroups).toEqual([2])

    playMove(result, 'd2', 'd4')
    expect(result.current.gameState.redoHistory).toEqual([])
    expect(result.current.gameState.redoGroups).toEqual([])

    // AI as White: AI plays e4, human plays e5, AI plays Nf3 -> undo removes pair (e5 + Nf3) leaving e4
    const whiteAi = renderHook(() => {
      const init = {
        ...initialGameState,
        mode: 'pvai' as const,
        aiSettings: { aiPlays: 'white' as const, depth: 2, moveTimeMs: 100 },
      }
      const { gameState, dispatch } = useGameState(init)
      const ur = useUndoRedo(gameState, dispatch, () => {})
      const ph = usePieceHandlers(dispatch)
      return { gameState, dispatch, ...ur, ...ph }
    })
    act(() => {
      whiteAi.result.current.dispatch({
        type: 'AI_MOVE',
        revision: whiteAi.result.current.gameState.aiRevision,
        move: { from: 'e2', to: 'e4' },
        timestamp: new Date('2026-12-13T12:00:00.000Z'),
      })
    })
    playMove(whiteAi.result, 'e7', 'e5')
    act(() => {
      whiteAi.result.current.dispatch({
        type: 'AI_MOVE',
        revision: whiteAi.result.current.gameState.aiRevision,
        move: { from: 'g1', to: 'f3' },
        timestamp: new Date('2026-12-13T12:00:00.000Z'),
      })
    })
    expect(whiteAi.result.current.gameState.moveHistory.map((m) => m.notation)).toEqual(['e4', 'e5', 'Nf3'])
    act(() => whiteAi.result.current.undoMove())
    expect(whiteAi.result.current.gameState.moveHistory.map((m) => m.notation)).toEqual(['e4'])
    expect(whiteAi.result.current.gameState.currentPlayer).toBe('black')
    act(() => whiteAi.result.current.redoMove())
    expect(whiteAi.result.current.gameState.moveHistory.map((m) => m.notation)).toEqual(['e4', 'e5', 'Nf3'])
    expect(whiteAi.result.current.gameState.currentPlayer).toBe('black')
  })
})
