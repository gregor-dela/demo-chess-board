import { describe, expect, it } from 'vitest'
import { gameReducer, initialGameState } from '../gameReducer'
import type { AiProgress } from '../../types/chess'

const sample: AiProgress = {
  source: 'search',
  depth: 3,
  maxDepth: 6,
  scoreCp: 42,
  pv: [{ from: 'e2', to: 'e4' }],
  elapsedMs: 1200,
  timeBudgetMs: 3000,
  bestMove: { from: 'e2', to: 'e4' },
}

describe('gameReducer - AI napredek (issue #14)', () => {
  it('privzeto stanje nima napredka, ne razmišlja in ima revizijo 0 brez napake', () => {
    expect(initialGameState.aiThinking).toBe(false)
    expect(initialGameState.aiProgress).toBeNull()
    expect(initialGameState.aiRevision).toBe(0)
    expect(initialGameState.aiError).toBeNull()
  })

  it('SET_AI_PROGRESS shrani napredek za aktivno revizijo in prezre zastarelo', () => {
    const next = gameReducer(initialGameState, { type: 'SET_AI_PROGRESS', progress: sample, revision: 0 })
    expect(next.aiProgress).toEqual(sample)

    const stale = gameReducer(next, { type: 'SET_AI_PROGRESS', progress: null, revision: 99 })
    expect(stale).toBe(next)
  })

  it('SET_AI_PROGRESS z null počisti napredek', () => {
    const withProgress = gameReducer(initialGameState, { type: 'SET_AI_PROGRESS', progress: sample, revision: 0 })
    const cleared = gameReducer(withProgress, { type: 'SET_AI_PROGRESS', progress: null, revision: 0 })
    expect(cleared.aiProgress).toBeNull()
  })

  it('SET_AI_THINKING(true) ohrani obstoječi napredek in prezre zastarelo revizijo', () => {
    const withProgress = gameReducer(initialGameState, { type: 'SET_AI_PROGRESS', progress: sample, revision: 0 })
    const next = gameReducer(withProgress, { type: 'SET_AI_THINKING', value: true, revision: 0 })
    expect(next.aiThinking).toBe(true)
    expect(next.aiProgress).toEqual(sample)

    const stale = gameReducer(next, { type: 'SET_AI_THINKING', value: false, revision: 99 })
    expect(stale).toBe(next)
  })

  it('SET_AI_THINKING(false) počisti napredek, da kartica ne ostane vidna', () => {
    const withProgress = gameReducer(initialGameState, { type: 'SET_AI_PROGRESS', progress: sample, revision: 0 })
    const next = gameReducer(withProgress, { type: 'SET_AI_THINKING', value: false, revision: 0 })
    expect(next.aiThinking).toBe(false)
    expect(next.aiProgress).toBeNull()
  })

  it('AI_FAILED nastavi napako enkrat za aktivno revizijo; zastarela napaka ne skrije novega napredka', () => {
    const pvai = {
      ...initialGameState,
      mode: 'pvai' as const,
      currentPlayer: 'black' as const,
      aiRevision: 3,
      aiThinking: true,
      aiProgress: sample,
    }
    const staleFail = gameReducer(pvai, { type: 'AI_FAILED', revision: 2, message: 'AI could not finish this turn.' })
    expect(staleFail).toBe(pvai)
    expect(staleFail.aiProgress).toEqual(sample)
    expect(staleFail.aiError).toBeNull()

    const failed = gameReducer(pvai, { type: 'AI_FAILED', revision: 3, message: 'AI could not finish this turn.' })
    expect(failed.aiThinking).toBe(false)
    expect(failed.aiProgress).toBeNull()
    expect(failed.aiError).toBe('AI could not finish this turn.')
  })

  it('RETRY_AI poveča revizijo in počisti napako le v aktivni AI potezi; v PvP ali ob koncu igre ne naredi ničesar', () => {
    const inPvp = { ...initialGameState, mode: 'pvp' as const, aiRevision: 2 }
    expect(gameReducer(inPvp, { type: 'RETRY_AI' })).toBe(inPvp)

    const ended = {
      ...initialGameState,
      mode: 'pvai' as const,
      currentPlayer: 'black' as const,
      gameStatus: 'checkmate' as const,
      aiRevision: 2,
    }
    expect(gameReducer(ended, { type: 'RETRY_AI' })).toBe(ended)

    const humanTurn = {
      ...initialGameState,
      mode: 'pvai' as const,
      currentPlayer: 'white' as const,
      aiRevision: 2,
    }
    expect(gameReducer(humanTurn, { type: 'RETRY_AI' })).toBe(humanTurn)

    const failedAiTurn = {
      ...initialGameState,
      mode: 'pvai' as const,
      currentPlayer: 'black' as const,
      aiRevision: 2,
      aiError: 'AI could not finish this turn.',
    }
    const retried = gameReducer(failedAiTurn, { type: 'RETRY_AI' })
    expect(retried.aiRevision).toBe(3)
    expect(retried.aiError).toBeNull()
  })

  it('RESET_GAME napreduje aiRevision od prejšnje vrednosti, kozmetične akcije je ne spremenijo', () => {
    const mid = { ...initialGameState, aiRevision: 5, boardTheme: 'emerald' as const }
    expect(gameReducer(mid, { type: 'TOGGLE_ORIENTATION' }).aiRevision).toBe(5)
    expect(gameReducer(mid, { type: 'SET_BOARD_THEME', theme: 'ocean' }).aiRevision).toBe(5)
    const reset = gameReducer(mid, { type: 'RESET_GAME' })
    expect(reset.aiRevision).toBe(6)
    expect(reset.boardTheme).toBe('emerald')
    expect(reset.aiError).toBeNull()
  })
})
