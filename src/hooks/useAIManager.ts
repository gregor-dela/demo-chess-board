import { Dispatch, useCallback, useEffect, useRef } from 'react'
import { GameAction, GameState, Square } from '../types/chess'
import { computeBestMoveProgressAsync } from '../engine/aiClient'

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
export const AI_FAILURE_MESSAGE = 'AI could not finish this turn.'

export const useAIManager = (gameState: GameState, dispatch: Dispatch<GameAction>) => {
  const aiBusyRef = useRef(false)
  const aiVersionRef = useRef(0)
  const aiThinkingTokenRef = useRef(0)

  const bumpAiVersion = useCallback(() => {
    aiVersionRef.current += 1
  }, [])

  const requestAiMove = useCallback(async () => {
    if (gameState.mode !== 'pvai') return
    if (gameState.gameStatus !== 'active' && gameState.gameStatus !== 'check') return
    if (gameState.currentPlayer !== (gameState.aiSettings?.aiPlays ?? 'black')) return
    if (gameState.aiError !== null) return
    if (gameState.pendingPromotion !== null) return
    if (aiBusyRef.current) return
    const revisionAtRequest = gameState.aiRevision
    const versionAtRequest = aiVersionRef.current
    const thinkingToken = ++aiThinkingTokenRef.current
    let failed = false
    aiBusyRef.current = true
    dispatch({ type: 'SET_AI_THINKING', value: true, revision: revisionAtRequest })
    try {
      // Oddamo nit brskalniku, preden zasedemo glavno nit z iskanjem: tako se izrišejo
      // poteza človeka, indikator "AI is thinking" in morebitni predhodni premove.
      await yieldToEventLoop()
      if (aiVersionRef.current !== versionAtRequest) return
      let best: { from: Square; to: Square } | null = null
      const progressStream = computeBestMoveProgressAsync(
        gameState,
        gameState.aiSettings?.depth ?? 3,
        gameState.aiSettings?.moveTimeMs ?? 1000
      )
      for await (const progress of progressStream) {
        if (aiVersionRef.current !== versionAtRequest) return
        dispatch({ type: 'SET_AI_PROGRESS', progress, revision: revisionAtRequest })
        best = progress.bestMove
      }
      if (aiVersionRef.current !== versionAtRequest) {
        return
      }
      if (best) {
        // Zadnje okno med razmišljanjem in potezo: obdelaj še morebitni klik premove,
        // preden AI odigra, da ga `applyMoveCore` lahko takoj izvede.
        await yieldToEventLoop()
        if (aiVersionRef.current !== versionAtRequest) return
        dispatch({ type: 'SELECT_SQUARE', square: best.from })
        dispatch({ type: 'MAKE_MOVE', from: best.from, to: best.to })
      } else {
        failed = true
        dispatch({ type: 'AI_FAILED', revision: revisionAtRequest, message: AI_FAILURE_MESSAGE })
      }
    } catch {
      if (aiVersionRef.current === versionAtRequest) {
        failed = true
        dispatch({ type: 'AI_FAILED', revision: revisionAtRequest, message: AI_FAILURE_MESSAGE })
      }
    } finally {
      // Indikator ugasnemo, dokler ta zahteva še "poseduje" žeton razmišljanja.
      // Tako ob preklicu (Undo/Reset/sprememba nastavitev) AI ne pusti viseti
      // "AI is thinking"; nova zahteva pa prevzame nov žeton in ponovno prižge indikator.
      if (!failed && aiThinkingTokenRef.current === thinkingToken) {
        dispatch({ type: 'SET_AI_THINKING', value: false, revision: revisionAtRequest })
      }
      aiBusyRef.current = false
    }
  }, [gameState, dispatch])

  useEffect(() => {
    void requestAiMove()
  }, [requestAiMove])

  return { requestAiMove, bumpAiVersion }
}
