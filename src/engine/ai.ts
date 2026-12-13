import { AiProgress, EngineMove, GameState } from '../types/chess'
import { search, resetSearchGlobals, extractPrincipalVariation, type RepetitionContext } from './search'
import { TTEntry } from './zobrist'
import { getBookMove } from './openingBook'
import { generatePositionKey } from '../utils/chessUtils'
import { checkLimits, isSearchInterruptedError, monotonicNow, type SearchLimits } from './searchLimits'

export interface ComputeBestMoveOptions {
  now?: () => number
  signal?: AbortSignal
}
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
  moveTimeMs = 1000,
  options?: ComputeBestMoveOptions
): AsyncGenerator<AiProgress, void, void> {
  const now = options?.now ?? monotonicNow
  const start = now()
  const budget = computeTimeBudget(state, moveTimeMs)
  const limits: SearchLimits = {
    deadline: start + budget,
    now,
    signal: options?.signal,
  }

  const book = await getBookMove(state)
  if (book) {
    yield {
      source: 'book',
      depth: 0,
      maxDepth: depth,
      scoreCp: 0,
      pv: [book],
      elapsedMs: Math.max(0, Math.round(now() - start)),
      timeBudgetMs: moveTimeMs,
      bestMove: book,
    }
    return
  }

  const style = state.aiSettings?.style ?? 'balanced'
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
  try {
    while (d <= depth) {
      let res: { score: number; move?: EngineMove }
      try {
        checkLimits(limits)
        const window = style === 'aggressive' ? 150 : style === 'positional' ? 80 : 100
        const alpha = lastScore - window
        const beta = lastScore + window
        res = search(
          state.board,
          state.currentPlayer,
          state.castlingRights,
          state.enPassantTarget,
          d,
          alpha,
          beta,
          tt,
          0,
          state.halfMoveClock ?? 0,
          repCtx,
          limits
        )
        if (!res.move || res.score <= alpha || res.score >= beta) {
          checkLimits(limits)
          res = search(
            state.board,
            state.currentPlayer,
            state.castlingRights,
            state.enPassantTarget,
            d,
            -Infinity,
            Infinity,
            tt,
            0,
            state.halfMoveClock ?? 0,
            repCtx,
            limits
          )
        }
      } catch (err) {
        if (isSearchInterruptedError(err)) {
          if (err.reason === 'abort') return
          break
        }
        throw err
      }

      if (res.move) best = res.move
      lastScore = res.score
      yield {
        source: 'search',
        depth: d,
        maxDepth: depth,
        scoreCp: toWhiteScore(res.score),
        pv: extractPrincipalVariation(state.board, state.currentPlayer, state.castlingRights, state.enPassantTarget, tt, Math.max(1, d)),
        elapsedMs: Math.max(0, Math.round(now() - start)),
        timeBudgetMs: budget,
        bestMove: best,
      }
      d++
      // Med globinami sprosti glavno nit, da brskalnik izriše UI in obdela morebitne
      // uporabniške klice (npr. nastavitev premove med razmišljanjem AI).
      await yieldToEventLoop()
    }
  } finally {
    pruneTranspositionTable(tt)
  }
}

/**
 * Ohranjena sinhronska oblika: porabi generator in vrne le končno najboljšo potezo.
 */
export async function computeBestMove(
  state: GameState,
  depth = 3,
  moveTimeMs = 1000,
  options?: ComputeBestMoveOptions
): Promise<EngineMove | null> {
  let best: EngineMove | null = null
  for await (const progress of computeBestMoveProgress(state, depth, moveTimeMs, options)) {
    best = progress.bestMove
  }
  return best
}
