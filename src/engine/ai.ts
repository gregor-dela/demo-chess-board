import { AiProgress, EngineMove, GameState } from '../types/chess'
import { search, resetSearchGlobals, extractPrincipalVariation, type RepetitionContext } from './search'
import { TTEntry } from './zobrist'
import { getBookMove } from './openingBook'
import { generatePositionKey } from '../utils/chessUtils'
// analysis helpers removed

const GLOBAL_TT: Map<bigint, TTEntry> = new Map()
const TT_MAX_SIZE = 100000
let nextRootToken = 1

/**
 * Odda kontrolo dogodkovni zanki na naslednje makroopravilo. Iskalnik je sicer
 * sinhron, zato brez tega zasede glavno nit in UI se ne more izrisati (npr. poteza
 * človeka) niti obdelati uporabniških klicev (nastavitev premove med razmišljanjem AI).
 */
const yieldToEventLoop = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0))

export function resetTranspositionTable(): void {
  GLOBAL_TT.clear()
  resetSearchGlobals()
}

/** Izračuna časovni budžet glede na fazo igre in stil (SRP: ločeno od iskalne zanke). */
const computeTimeBudget = (state: GameState, moveTimeMs: number): number => {
  const earlyGame = state.moveHistory.length < 8
  const inCheck = state.gameStatus === 'check'
  const style = state.aiSettings?.style ?? 'balanced'
  let budget = moveTimeMs
  if (inCheck) budget = Math.floor(moveTimeMs * 1.8)
  else if (earlyGame) budget = Math.floor(moveTimeMs * 0.7)
  if (style === 'aggressive') budget = Math.floor(budget * 1.15)
  if (style === 'positional') budget = Math.floor(budget * 1.0)
  return budget
}

/** Ob prekoračitvi velikosti TT odstrani približno polovico vnosov (CS-008). */
const pruneTranspositionTable = (tt: Map<bigint, TTEntry>): void => {
  if (tt.size <= TT_MAX_SIZE) return
  let count = 0
  const half = Math.floor(tt.size / 2)
  for (const k of tt.keys()) {
    tt.delete(k)
    count++
    if (count >= half) break
  }
}

/**
 * Iterativno poglabljanje z napredkom (issue #14).
 * Za vsako dokončano globino vrne `AiProgress` (globina, ocena, PV, pretečeni čas),
 * zadnji yield pa nosi končno najboljšo potezo. Če je na voljo otvoritvena poteza,
 * vrne en sam zapis z `source: 'book'`.
 */
export async function* computeBestMoveProgress(
  state: GameState,
  depth = 3,
  moveTimeMs = 1000
): AsyncGenerator<AiProgress, void, void> {
  const start = Date.now()
  const book = await getBookMove(state)
  if (book) {
    yield {
      source: 'book',
      depth: 0,
      maxDepth: depth,
      scoreCp: 0,
      pv: [book],
      elapsedMs: Date.now() - start,
      timeBudgetMs: moveTimeMs,
      bestMove: book,
    }
    return
  }

  const style = state.aiSettings?.style ?? 'balanced'
  const budget = computeTimeBudget(state, moveTimeMs)
  const tt = GLOBAL_TT
  const rootKey = generatePositionKey(state.board, state.currentPlayer, state.castlingRights, state.enPassantTarget)
  const historyCounts = { ...(state.positionCounts ?? {}) }
  if (!historyCounts[rootKey]) {
    historyCounts[rootKey] = 1
  }
  const repCtx: RepetitionContext = {
    history: historyCounts,
    path: new Map(),
    rootToken: nextRootToken++,
  }
  // Ocena iz iskanja je z vidika strani na potezi (AI); za UI jo pretvorimo na vidik belih.
  const toWhiteScore = (score: number): number => (state.currentPlayer === 'white' ? score : -score)

  let best: EngineMove | null = null
  let lastScore = 0
  let d = 1
  while (d <= depth && Date.now() - start < budget) {
    const window = style === 'aggressive' ? 150 : style === 'positional' ? 80 : 100
    const alpha = lastScore - window
    const beta = lastScore + window
    let res = search(state.board, state.currentPlayer, state.castlingRights, state.enPassantTarget, d, alpha, beta, tt, 0, state.halfMoveClock ?? 0, repCtx)
    if (!res.move || res.score <= alpha || res.score >= beta) {
      res = search(state.board, state.currentPlayer, state.castlingRights, state.enPassantTarget, d, -Infinity, Infinity, tt, 0, state.halfMoveClock ?? 0, repCtx)
    }
    if (res.move) best = res.move
    lastScore = res.score
    yield {
      source: 'search',
      depth: d,
      maxDepth: depth,
      scoreCp: toWhiteScore(res.score),
      pv: extractPrincipalVariation(state.board, state.currentPlayer, state.castlingRights, state.enPassantTarget, tt, Math.max(1, d)),
      elapsedMs: Date.now() - start,
      timeBudgetMs: budget,
      bestMove: best,
    }
    d++
    // Med globinami sprosti glavno nit, da brskalnik izriše UI in obdela morebitne
    // uporabniške klice (npr. nastavitev premove med razmišljanjem AI).
    await yieldToEventLoop()
  }
  pruneTranspositionTable(tt)
}

/**
 * Ohranjena sinhronska oblika: porabi generator in vrne le končno najboljšo potezo.
 */
export async function computeBestMove(state: GameState, depth = 3, moveTimeMs = 1000): Promise<EngineMove | null> {
  let best: EngineMove | null = null
  for await (const progress of computeBestMoveProgress(state, depth, moveTimeMs)) {
    best = progress.bestMove
  }
  return best
}
