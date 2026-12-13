import { beforeEach, expect, test } from 'vitest'
import { getBookMove, resetOpeningBookCache } from '../openingBook'
import { gameReducer, initialGameState } from '../../hooks/gameReducer'
import type { GameState } from '../../types/chess'

function afterE4(style: 'aggressive' | 'positional' | 'balanced'): GameState {
  let state: GameState = initialGameState
  state = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e2' })
  state = gameReducer(state, { type: 'MAKE_MOVE', from: 'e2', to: 'e4' })
  return {
    ...state,
    mode: 'pvai',
    aiSettings: { aiPlays: 'black', style, depth: 3, moveTimeMs: 300, autoAnalyze: false },
  }
}

beforeEach(() => {
  resetOpeningBookCache()
})

test('aggressive style suggests c5 after e4 (black to move)', async () => {
  const m = await getBookMove(afterE4('aggressive'))
  expect(m).toBeTruthy()
  expect(m?.from).toBe('c7')
  expect(m?.to).toBe('c5')
})

test('positional style suggests e6 or c6 after e4 (black to move)', async () => {
  const m = await getBookMove(afterE4('positional'))
  expect(m).toBeTruthy()
  const code = (m?.from || '') + (m?.to || '')
  expect(['e7e6', 'c7c6']).toContain(code)
})
