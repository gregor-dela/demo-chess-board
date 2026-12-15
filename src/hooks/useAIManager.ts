import { Dispatch, useCallback, useEffect, useRef } from 'react'
import { EngineMove, GameAction, GameState } from '../types/chess'
import { computeBestMoveProgressAsync } from '../engine/aiClient'
import { AI_FAILURE_MESSAGE } from './gameReducer'

/**
 * Odda kontrolo dogodkovni zanki na naslednje makroopravilo. Iskanje AI pri večjih
 * globinah traja več sekund; brez tega brskalnik ne bi izrisal poteze človeka niti
 * obdelal klicev pred začetkom iskanja (iskanje sicer teče v workerju, `yield` pa
 * zagotovi, da se indikator in poteza izrišeta). `await` na mikroopravilu ne zadošča.
 */
const yieldToEventLoop = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0))

/**
 * Upravlja življenjski cikel AI poteze:
 * - samodejno zahteva potezo, ko je v pvai načinu na potezi AI
 * - med iskanjem sproti objavlja napredek (`SET_AI_PROGRESS`) za UI (issue #14)
 * - `aiVersionRef` (prek `bumpAiVersion`) prepreči izvajanje zastarelih potez
 *   po Undo/Redo/Reset/spremembi nastavitev
 */
export { AI_FAILURE_MESSAGE }

export const useAIManager = (gameState: GameState, dispatch: Dispatch<GameAction>, suspend = false) => {
  const aiVersionRef = useRef(0)
  const aiThinkingTokenRef = useRef(0)
  const activeControllerRef = useRef<AbortController | null>(null)
  const latestStateRef = useRef(gameState)
  latestStateRef.current = gameState

  const cancelActiveRequest = useCallback(() => {
    aiVersionRef.current += 1
    if (activeControllerRef.current) {
      activeControllerRef.current.abort()
      activeControllerRef.current = null
    }
  }, [])

  const bumpAiVersion = cancelActiveRequest

  const runAiRequestForState = useCallback(async (snapshot: GameState, controller: AbortController) => {
    const { signal } = controller
    const revisionAtRequest = snapshot.aiRevision
    const versionAtRequest = aiVersionRef.current
    const thinkingToken = ++aiThinkingTokenRef.current
    let failed = false

    const isObsolete = (): boolean => signal.aborted || aiVersionRef.current !== versionAtRequest

    dispatch({ type: 'SET_AI_THINKING', value: true, revision: revisionAtRequest })
    try {
      // Oddamo nit brskalniku, preden zasedemo glavno nit z iskanjem: tako se izrišejo
      // poteza človeka, indikator "AI is thinking" in morebitni predhodni premove.
      await yieldToEventLoop()
      if (isObsolete()) return
      let best: EngineMove | null = null
      const progressStream = computeBestMoveProgressAsync(
        snapshot,
        snapshot.aiSettings?.depth ?? 3,
        snapshot.aiSettings?.moveTimeMs ?? 1000,
        signal
      )
      for await (const progress of progressStream) {
        if (isObsolete()) return
        dispatch({ type: 'SET_AI_PROGRESS', progress, revision: revisionAtRequest })
        best = progress.bestMove
      }
      if (isObsolete()) return
      if (best) {
        // Zadnje okno med razmišljanjem in potezo: obdelaj še morebitni klik premove,
        // preden AI odigra, da ga `applyMoveCore` lahko takoj izvede.
        await yieldToEventLoop()
        if (isObsolete()) return
        dispatch({ type: 'AI_MOVE', revision: revisionAtRequest, move: best, timestamp: new Date() })
      } else {
        failed = true
        dispatch({ type: 'AI_FAILED', revision: revisionAtRequest, message: AI_FAILURE_MESSAGE })
      }
    } catch {
      if (!isObsolete()) {
        failed = true
        dispatch({ type: 'AI_FAILED', revision: revisionAtRequest, message: AI_FAILURE_MESSAGE })
      }
    } finally {
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null
      }
      // Indikator ugasnemo, dokler ta zahteva še "poseduje" žeton razmišljanja.
      // Zastarela revizija se v reduktorju tiho zavrže; pri ročnem preklicu pa
      // ugasne indikator.
      if (!failed && aiThinkingTokenRef.current === thinkingToken) {
        dispatch({ type: 'SET_AI_THINKING', value: false, revision: revisionAtRequest })
      }
    }
  }, [dispatch])

  const aiPlays = gameState.aiSettings?.aiPlays ?? 'black'
  const shouldRunAi =
    !suspend &&
    gameState.mode === 'pvai' &&
    (gameState.gameStatus === 'active' || gameState.gameStatus === 'check') &&
    gameState.currentPlayer === aiPlays &&
    gameState.aiError === null &&
    gameState.pendingPromotion === null

  useEffect(() => {
    if (!shouldRunAi) {
      return
    }
    const snapshot = latestStateRef.current
    const controller = new AbortController()
    activeControllerRef.current = controller
    void runAiRequestForState(snapshot, controller)
    return () => {
      controller.abort()
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null
      }
    }
  }, [
    shouldRunAi,
    gameState.aiRevision,
    runAiRequestForState,
  ])

  const requestAiMove = useCallback(async () => {
    const snapshot = latestStateRef.current
    if (snapshot.mode !== 'pvai') return
    if (snapshot.gameStatus !== 'active' && snapshot.gameStatus !== 'check') return
    if (snapshot.currentPlayer !== (snapshot.aiSettings?.aiPlays ?? 'black')) return
    if (snapshot.aiError !== null || snapshot.pendingPromotion !== null) return
    if (activeControllerRef.current) return
    const controller = new AbortController()
    activeControllerRef.current = controller
    await runAiRequestForState(snapshot, controller)
  }, [runAiRequestForState])

  return { requestAiMove, bumpAiVersion }
}
