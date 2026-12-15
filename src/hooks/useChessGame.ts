import { useCallback, useEffect, useMemo, useState } from 'react'
import { BoardTheme, GameState, MovePreview } from '../types/chess'
import { resetAIClient } from '../engine/aiClient'
import { initialGameState } from './gameReducer'
import { useGameState } from './useGameState'
import { usePieceHandlers } from './usePieceHandlers'
import { useUndoRedo } from './useUndoRedo'
import { useAIManager } from './useAIManager'
import { usePgnActions } from './usePgnActions'
import { createBrowserFilePort, FilePort, isTauriRuntime } from '../shell/files'

export { initialGameState }

/**
 * Kompozicija štirih specializiranih hookov (SRP):
 * `useGameState`, `usePieceHandlers`, `useUndoRedo`, `useAIManager`.
 * Tu ostanejo le še tanki `dispatch` ovoji za akcije, ki ne sodijo v nobenega od njih.
 */
export const useChessGame = (
  initialState: GameState = initialGameState,
  filePort?: FilePort,
  menuSubscribe?: (handler: (id: string) => void) => () => void,
) => {
  const { gameState, dispatch } = useGameState(initialState)
  const [desktopPort, setDesktopPort] = useState<FilePort | null>(null)
  useEffect(() => {
    if (filePort || !isTauriRuntime()) return undefined
    let cancelled = false
    void import('../shell/tauriPort').then((mod) => {
      if (!cancelled) setDesktopPort(mod.tauriFilePort())
    })
    return () => {
      cancelled = true
    }
  }, [filePort])
  const port = useMemo(
    () => filePort ?? desktopPort ?? createBrowserFilePort(document),
    [desktopPort, filePort],
  )
  const { requestAiMove, bumpAiVersion } = useAIManager(gameState, dispatch)
  const { handleSquareClick, handlePieceDrop, handleDeselect } = usePieceHandlers(dispatch)
  const { undoMove, redoMove, canUndo, canRedo } = useUndoRedo(gameState, dispatch, bumpAiVersion)

  // Predogled poteze iz zgodovine (issue #13) je čisto UI stanje: hranimo ga ločeno
  // od `gameState`, da hover/fokus vrstice v zgodovini ne sproži re-renderja celotnega
  // drevesa (plošče in kontrolnega panela) — osvežita se le plošča in prizadeti polji.
  const [previewMove, setPreviewMoveState] = useState<MovePreview | null>(null)

  // Predogled ni več smiseln, ko se zgodovina spremeni (poteza, undo, redo, nova igra).
  useEffect(() => {
    setPreviewMoveState(null)
  }, [gameState.moveHistory])

  const resetGame = useCallback(() => {
    bumpAiVersion()
    resetAIClient()
    dispatch({ type: 'RESET_GAME' })
  }, [bumpAiVersion, dispatch])

  const completePromotion = useCallback((piece: 'queen' | 'rook' | 'bishop' | 'knight') => {
    bumpAiVersion()
    dispatch({ type: 'COMPLETE_PROMOTION', piece, timestamp: new Date() })
  }, [bumpAiVersion, dispatch])

  const cancelPromotion = useCallback(() => {
    bumpAiVersion()
    dispatch({ type: 'CANCEL_PROMOTION' })
  }, [bumpAiVersion, dispatch])

  const cancelPremove = useCallback(() => {
    dispatch({ type: 'CLEAR_PREMOVE' })
  }, [dispatch])

  const toggleOrientation = useCallback(() => {
    dispatch({ type: 'TOGGLE_ORIENTATION' })
  }, [dispatch])

  const toggleMode = useCallback(() => {
    bumpAiVersion()
    resetAIClient()
    dispatch({ type: 'TOGGLE_MODE' })
  }, [bumpAiVersion, dispatch])

  const setAiSettings = useCallback((settings: Partial<NonNullable<GameState['aiSettings']>>) => {
    bumpAiVersion()
    resetAIClient()
    dispatch({ type: 'SET_AI_SETTINGS', settings })
  }, [bumpAiVersion, dispatch])

  const setPreviewMove = useCallback((move: MovePreview | null) => {
    setPreviewMoveState(move)
  }, [])

  const setBoardTheme = useCallback((theme: BoardTheme) => {
    dispatch({ type: 'SET_BOARD_THEME', theme })
  }, [dispatch])

  const retryAI = useCallback(() => {
    bumpAiVersion()
    dispatch({ type: 'RETRY_AI' })
  }, [bumpAiVersion, dispatch])

  const beforeLoad = useCallback(() => {
    bumpAiVersion()
    resetAIClient()
  }, [bumpAiVersion])

  const { openPgn, savePgn, exportArchive, pgnNotice } = usePgnActions(
    gameState,
    dispatch,
    port,
    menuSubscribe,
    beforeLoad,
  )

  return {
    gameState,
    previewMove,
    handleSquareClick,
    handlePieceDrop,
    handleDeselect,
    resetGame,
    undoMove,
    redoMove,
    canUndo,
    canRedo,
    completePromotion,
    cancelPromotion,
    cancelPremove,
    toggleOrientation,
    toggleMode,
    setAiSettings,
    setPreviewMove,
    setBoardTheme,
    retryAI,
    requestAiMove,
    openPgn,
    savePgn,
    exportArchive,
    pgnNotice,
  }
}
