import { AiProgress, EngineMove, GameState } from '../types/chess'
import { search, resetSearchGlobals, extractPrincipalVariation, type RepetitionContext } from './search'
import { TTEntry } from './zobrist'
import { getBookMove } from './openingBook'
import { generatePositionKey } from '../utils/chessUtils'
import { BOARD_SIZE, getCoordinatesFromSquare, getSquareFromCoordinates } from '../utils/board'
import { getValidMoves, isInsufficientMaterial } from '../utils/moveValidation'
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

/** Največji `moveTimeMs`, pri katerem `computeTimeBudget` ne preseže trde ure. */
export function moveTimeWithinCap(state: GameState, capMs: number): number {
  if (capMs <= 0) return 0
  const scaled = computeTimeBudget(state, capMs)
  if (scaled <= capMs) return capMs
  return Math.floor((capMs * capMs) / scaled)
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

/** Vrne prvo zakonito potezo za živo, še trajajočo pozicijo (rezerva ob izteku časa pred globino 1). */
export function firstLegalMove(state: GameState): EngineMove | null {
  if (state.gameStatus !== 'active' && state.gameStatus !== 'check') return null
  if ((state.halfMoveClock ?? 0) >= 100) return null
  if (isInsufficientMaterial(state.board)) return null
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const piece = state.board[r][c]
      if (!piece || piece.color !== state.currentPlayer) continue
      const from = getSquareFromCoordinates(r, c)
      const targets = getValidMoves(
        state.board,
        from,
        state.currentPlayer,
        state.castlingRights,
        state.enPassantTarget
      )
      if (targets.length > 0) {
        const to = targets[0]
        const [tr] = getCoordinatesFromSquare(to)
        const isPromo =
          piece.type === 'pawn' &&
          ((piece.color === 'white' && tr === 0) || (piece.color === 'black' && tr === 7))
        return isPromo ? { from, to, promotion: 'queen' } : { from, to }
      }
    }
  }
  return null
}

/**
 * Iterativno poglabljanje z napredkom (issue #14).
 * Za vsako dokončano globino vrne `AiProgress` (globina, ocena, PV, pretečeni čas),
 * zadnji yield pa nosi končno najboljšo potezo. Če je na voljo otvoritvena poteza,
 * vrne en sam zapis z `source: 'book'`. Če čas poteče pred globino 1, vrne zakonito
 * rezervno potezo z `source: 'fallback'`.
 */
export async function* computeBestMoveProgress(
  state: GameState,
  depth = 3,
  moveTimeMs = 1000,
  options?: ComputeBestMoveOptions
): AsyncGenerator<AiProgress, void, void> {
  if (state.gameStatus !== 'active' && state.gameStatus !== 'check') return
  if (options?.signal?.aborted) return

  const now = options?.now ?? monotonicNow
  const start = now()
  const budget = computeTimeBudget(state, moveTimeMs)
  const limits: SearchLimits = {
    deadline: start + budget,
    now,
    signal: options?.signal,
  }
  const fallbackMove = firstLegalMove(state)

  let book: EngineMove | null = null
  let timedOut = false
  try {
    book = await getBookMove(state, limits)
  } catch (err) {
    if (isSearchInterruptedError(err)) {
      if (err.reason === 'abort') return
      timedOut = true
    } else {
      throw err
    }
  }
  if (book) {
    yield {
      source: 'book',
      depth: 0,
      maxDepth: depth,
      scoreCp: 0,
      pv: [book],
      elapsedMs: Math.max(0, Math.round(now() - start)),
      timeBudgetMs: budget,
      bestMove: book,
    }
    return
  }

  const style = state.aiSettings?.style ?? 'balanced'
  const tt = GLOBAL_TT
  const halfMoveClock = state.halfMoveClock ?? 0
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
  let yieldedAny = false
  let d = 1
  try {
    while (!timedOut && d <= depth) {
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
          halfMoveClock,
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
            halfMoveClock,
            repCtx,
            limits
          )
        }
      } catch (err) {
        if (isSearchInterruptedError(err)) {
          if (err.reason === 'abort') return
          timedOut = true
          break
        }
        throw err
      }

      if (res.move) best = res.move
      lastScore = res.score
      yieldedAny = true
      yield {
        source: 'search',
        depth: d,
        maxDepth: depth,
        scoreCp: toWhiteScore(res.score),
        pv: extractPrincipalVariation(
          state.board, state.currentPlayer, state.castlingRights, state.enPassantTarget,
          tt, d, halfMoveClock, repCtx
        ),
        elapsedMs: Math.max(0, Math.round(now() - start)),
        timeBudgetMs: budget,
        bestMove: best,
      }
      d++
      // Med globinami sprosti glavno nit, da brskalnik izriše UI in obdela morebitne
      // uporabniške klice (npr. nastavitev premove med razmišljanjem AI).
      await yieldToEventLoop()
    }

    if (!yieldedAny && timedOut && !options?.signal?.aborted && fallbackMove) {
      yield {
        source: 'fallback',
        depth: 0,
        maxDepth: depth,
        scoreCp: 0,
        pv: [fallbackMove],
        elapsedMs: Math.max(0, Math.round(now() - start)),
        timeBudgetMs: budget,
        bestMove: fallbackMove,
      }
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
