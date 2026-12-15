import { describe, expect, test } from 'vitest'
import { search, resetSearchGlobals, type RepetitionContext } from '../search'
import { computeBestMoveProgress, resetTranspositionTable } from '../ai'
import {
  createSearchStats,
  isSearchInterruptedError,
  monotonicNow,
  type SearchStats,
} from '../searchLimits'
import { gameReducer, initialGameState } from '../../hooks/gameReducer'
import { applyEngineMove, createInitialBoard, createInitialCastlingRights, generatePositionKey } from '../../utils/chessUtils'
import { KIWIPETE_FEN, NO_CASTLING_RIGHTS, parseFen, position } from '../../test/chessTestUtils'
import type { AiProgress, Board, CastlingRights, GameState, PieceColor, Square } from '../../types/chess'
import type { TTEntry } from '../zobrist'

const IS_BENCHMARK = import.meta.env.MODE === 'benchmark'
const PER_RUN_DEADLINE_MS = 5000
const KIWIPETE_NODE_BUDGET = 15000

// Tractable simplified middlegame (rooks + knights + pawns, symmetrical pawn structure)
const MIDDLEGAME_FEN = '4r1k1/pp3ppp/2n2n2/3p4/3P4/2N2N2/PP3PPP/4R1K1 w - - 0 15'

interface BenchFixture {
  name: string
  board: Board
  turn: PieceColor
  rights: CastlingRights
  enPassant: Square | null
  halfMoveClock: number
  history: Record<string, number>
  maxNodes?: number
}

function buildBb5GameState(): GameState {
  let state: GameState = initialGameState
  const moves: Array<[Square, Square]> = [
    ['e2', 'e4'],
    ['e7', 'e5'],
    ['g1', 'f3'],
    ['b8', 'c6'],
    ['f1', 'b5'],
  ]
  const timestamp = new Date('2026-12-13T12:00:00.000Z')
  for (const [from, to] of moves) {
    state = gameReducer(state, { type: 'SELECT_SQUARE', square: from, timestamp })
    state = gameReducer(state, { type: 'MAKE_MOVE', from, to, timestamp })
  }
  return {
    ...state,
    mode: 'pvai',
    aiSettings: {
      aiPlays: 'black',
      depth: 6,
      moveTimeMs: 1200,
      autoAnalyze: false,
      style: 'balanced',
    },
  }
}

function buildFixtures(): BenchFixture[] {
  const initialBoard = createInitialBoard()
  const initialRights = createInitialCastlingRights()
  const initKey = generatePositionKey(initialBoard, 'white', initialRights, null)

  const bb5 = buildBb5GameState()
  const middlegame = parseFen(MIDDLEGAME_FEN)
  const middlegameKey = generatePositionKey(
    middlegame.board,
    middlegame.turn,
    middlegame.rights,
    middlegame.enPassant
  )

  const kiwipete = parseFen(KIWIPETE_FEN)
  const kiwiKey = generatePositionKey(kiwipete.board, kiwipete.turn, kiwipete.rights, kiwipete.enPassant)
  const tactical: BenchFixture = {
    name: 'kiwipete',
    board: kiwipete.board,
    turn: kiwipete.turn,
    rights: kiwipete.rights,
    enPassant: kiwipete.enPassant,
    halfMoveClock: 0,
    history: { [kiwiKey]: 1 },
  }

  const rookEndgame = position(
    {
      e1: { type: 'king', color: 'white', hasMoved: true },
      a1: { type: 'rook', color: 'white', hasMoved: true },
      e8: { type: 'king', color: 'black', hasMoved: true },
    },
    'white',
    0
  )
  const rookKey = generatePositionKey(rookEndgame.board, 'white', NO_CASTLING_RIGHTS, null)

  return [
    {
      name: 'initial',
      board: initialBoard,
      turn: 'white',
      rights: initialRights,
      enPassant: null,
      halfMoveClock: 0,
      history: { [initKey]: 1 },
    },
    {
      name: 'bb5',
      board: bb5.board,
      turn: bb5.currentPlayer,
      rights: bb5.castlingRights,
      enPassant: bb5.enPassantTarget,
      halfMoveClock: bb5.halfMoveClock,
      history: { ...bb5.positionCounts },
    },
    {
      name: 'rook-knight-middlegame',
      board: middlegame.board,
      turn: middlegame.turn,
      rights: middlegame.rights,
      enPassant: middlegame.enPassant,
      halfMoveClock: 0,
      history: { [middlegameKey]: 1 },
    },
    {
      name: 'rook-endgame',
      board: rookEndgame.board,
      turn: 'white',
      rights: NO_CASTLING_RIGHTS,
      enPassant: null,
      halfMoveClock: 0,
      history: { [rookKey]: 1 },
    },
    tactical,
    { ...tactical, name: 'kiwipete-censored', maxNodes: KIWIPETE_NODE_BUDGET },
  ]
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

describe('chess search benchmark suite (Task 16)', () => {
  test('timing harness stays opt-in outside benchmark mode', () => {
    expect(typeof IS_BENCHMARK).toBe('boolean')
  })

  for (const fx of buildFixtures()) {
    const label = fx.maxNodes
      ? `fixed-node-budget (${fx.maxNodes} nodes, depth 4 censored): ${fx.name} (1 warm-up + 7 measured runs)`
      : `fixed-depth 4 full-window: ${fx.name} (1 warm-up + 7 measured runs)`

    test.runIf(IS_BENCHMARK)(
      label,
      () => {
        const samplesMs: number[] = []
        let refMove = ''
        let refScore: number | null = null
        let refCensoredReason: string | null = null
        let refStats: SearchStats = createSearchStats()

        // 1 warm-up + 7 measured runs, each bounded by a real monotonic deadline
        for (let run = 0; run < 8; run++) {
          resetSearchGlobals()
          const tt = new Map()
          const repCtx: RepetitionContext = { history: { ...fx.history }, path: new Map() }
          const stats = createSearchStats()
          const t0 = monotonicNow()
          let moveStr = 'incomplete'
          let score: number | null = null
          let censoredReason: string | null = null

          try {
            const res = search(
              fx.board,
              fx.turn,
              fx.rights,
              fx.enPassant,
              4,
              -Infinity,
              Infinity,
              tt,
              0,
              fx.halfMoveClock,
              repCtx,
              {
                deadline: t0 + PER_RUN_DEADLINE_MS,
                now: monotonicNow,
                stats,
                maxNodes: fx.maxNodes,
              }
            )
            moveStr = res.move
              ? `${res.move.from}-${res.move.to}${res.move.promotion ? '=' + res.move.promotion : ''}`
              : 'none'
            score = res.score
          } catch (err) {
            if (isSearchInterruptedError(err)) {
              censoredReason = err.reason
            } else {
              throw err
            }
          }

          const elapsed = Number((monotonicNow() - t0).toFixed(2))
          // Ensure every non-censored fixture completed within the deadline
          if (!fx.maxNodes) {
            expect(censoredReason).toBeNull()
          } else {
            expect(censoredReason).toBe('node_limit')
          }

          if (run === 0) {
            refMove = moveStr
            refScore = score
            refCensoredReason = censoredReason
            refStats = stats
          } else {
            expect(moveStr).toBe(refMove)
            expect(score).toBe(refScore)
            expect(censoredReason).toBe(refCensoredReason)
            expect(stats).toEqual(refStats)
            samplesMs.push(elapsed)
          }
        }

        const row = {
          position: fx.name,
          depth: 4,
          censored: refCensoredReason !== null,
          censoredReason: refCensoredReason,
          maxNodes: fx.maxNodes ?? null,
          deadlineMs: PER_RUN_DEADLINE_MS,
          move: refMove,
          score: refScore,
          stats: refStats,
          samplesMs,
          medianMs: Number(median(samplesMs).toFixed(2)),
        }
        console.log('BENCH_FIXED_DEPTH_4=' + JSON.stringify(row))
        expect(samplesMs).toHaveLength(7)
      },
      60000
    )
  }

  test.runIf(IS_BENCHMARK)(
    'timed difficulty-6 runs on off-book Bb5 (5 fresh-table runs)',
    async () => {
      const bb5 = buildBb5GameState()
      const runs: Array<{
        run: number
        configuredBudgetMs: number
        effectiveBudgetMs: number
        elapsedMs: number
        lastDepth: number
        move: string
        scoreCp: number
        source: string
      }> = []

      for (let i = 1; i <= 5; i++) {
        resetTranspositionTable()
        resetSearchGlobals()
        const t0 = monotonicNow()
        let last: AiProgress | null = null
        for await (const p of computeBestMoveProgress(bb5, 6, 1200)) {
          last = p
        }
        const elapsedMs = Number((monotonicNow() - t0).toFixed(2))
        expect(last).not.toBeNull()
        expect(last!.bestMove).not.toBeNull()
        runs.push({
          run: i,
          configuredBudgetMs: 1200,
          effectiveBudgetMs: last!.timeBudgetMs,
          elapsedMs,
          lastDepth: last!.depth,
          move: `${last!.bestMove!.from}-${last!.bestMove!.to}`,
          scoreCp: last!.scoreCp,
          source: last!.source ?? 'search',
        })
      }

      console.log('BENCH_TIMED_BB5=' + JSON.stringify(runs))
      expect(runs).toHaveLength(5)
    },
    60000
  )

  test.runIf(IS_BENCHMARK)(
    'timed difficulty-6 runs on off-book Bb5 with a warm table (5 runs, table kept)',
    async () => {
      const bb5 = buildBb5GameState()
      resetTranspositionTable()
      const runs: Array<{
        run: number
        elapsedMs: number
        lastDepth: number
        move: string
        scoreCp: number
      }> = []
      for (let i = 1; i <= 5; i++) {
        resetSearchGlobals()
        const t0 = monotonicNow()
        let last: AiProgress | null = null
        for await (const p of computeBestMoveProgress(bb5, 6, 1200)) {
          last = p
        }
        expect(last?.bestMove).toBeTruthy()
        runs.push({
          run: i,
          elapsedMs: Number((monotonicNow() - t0).toFixed(2)),
          lastDepth: last!.depth,
          move: `${last!.bestMove!.from}-${last!.bestMove!.to}`,
          scoreCp: last!.scoreCp,
        })
      }
      console.log('BENCH_TIMED_BB5_WARM=' + JSON.stringify(runs))
      expect(runs).toHaveLength(5)
    },
    60000
  )

  test.runIf(IS_BENCHMARK)(
    'depth-4 table reuse: repeated search, successive depths, and one move later',
    () => {
      const fixtures = buildFixtures().filter((fx) => fx.name !== 'kiwipete' && fx.name !== 'kiwipete-censored')
      const rows = []
      for (const fx of fixtures) {
        const play = (
          board: Board,
          turn: PieceColor,
          rights: CastlingRights,
          enPassant: Square | null,
          clock: number,
          history: Record<string, number>,
          depth: number,
          tt: Map<bigint, TTEntry>,
          rootToken: number
        ) => {
          resetSearchGlobals()
          const stats = createSearchStats()
          const repCtx: RepetitionContext = { history, path: new Map(), rootToken }
          const t0 = monotonicNow()
          const res = search(
            board, turn, rights, enPassant, depth, -Infinity, Infinity, tt, 0, clock, repCtx,
            { deadline: t0 + PER_RUN_DEADLINE_MS, now: monotonicNow, stats }
          )
          return {
            elapsedMs: Number((monotonicNow() - t0).toFixed(2)),
            move: res.move,
            score: res.score,
            stats,
          }
        }

        const tt = new Map<bigint, TTEntry>()
        const cold = play(
          fx.board, fx.turn, fx.rights, fx.enPassant, fx.halfMoveClock, { ...fx.history }, 4, tt, 1
        )
        expect(cold.move).toBeTruthy()
        const warmSamples: number[] = []
        let warm = cold
        for (let token = 2; token <= 4; token++) {
          warm = play(
            fx.board, fx.turn, fx.rights, fx.enPassant, fx.halfMoveClock, { ...fx.history }, 4, tt, token
          )
          expect(warm.score).toBe(cold.score)
          expect(warm.move).toEqual(cold.move)
          expect(warm.stats.nodes).toBeLessThan(cold.stats.nodes)
          expect(warm.stats.ttScoreReuses).toBeGreaterThan(0)
          warmSamples.push(warm.elapsedMs)
        }

        const successiveTt = new Map<bigint, TTEntry>()
        let successive = cold
        for (let depth = 1; depth <= 4; depth++) {
          successive = play(
            fx.board, fx.turn, fx.rights, fx.enPassant, fx.halfMoveClock, { ...fx.history }, depth, successiveTt, 10 + depth
          )
        }
        expect(successive.score).toBe(cold.score)

        const applied = applyEngineMove(
          fx.board, cold.move!.from, cold.move!.to, fx.rights, fx.enPassant,
          { applyPromotion: true, promotionPiece: cold.move!.promotion ?? 'queen' }
        )
        expect(applied).not.toBeNull()
        const nextTurn: PieceColor = fx.turn === 'white' ? 'black' : 'white'
        const nextClock = applied!.captured || applied!.moved.type === 'pawn' ? 0 : fx.halfMoveClock + 1
        const nextHistory = { ...fx.history }
        const nextKey = generatePositionKey(applied!.board, nextTurn, applied!.nextRights, applied!.nextEnPassant)
        nextHistory[nextKey] = (nextHistory[nextKey] ?? 0) + 1
        const movedCold = play(
          applied!.board, nextTurn, applied!.nextRights, applied!.nextEnPassant,
          nextClock, nextHistory, 4, new Map<bigint, TTEntry>(), 20
        )
        const movedWarm = play(
          applied!.board, nextTurn, applied!.nextRights, applied!.nextEnPassant,
          nextClock, nextHistory, 4, tt, 21
        )
        expect(movedWarm.score).toBe(movedCold.score)

        const share = (stats: SearchStats) => stats.ttPositionHits === 0
          ? 0
          : Number(((stats.ttScoreReuses + stats.ttCutoffs) / stats.ttPositionHits).toFixed(4))
        rows.push({
          position: fx.name,
          coldMs: cold.elapsedMs,
          warmMedianMs: Number(median(warmSamples).toFixed(2)),
          coldNodes: cold.stats.nodes,
          warmNodes: warm.stats.nodes,
          repeated: {
            positionHits: warm.stats.ttPositionHits,
            scoreReuses: warm.stats.ttScoreReuses,
            cutoffs: warm.stats.ttCutoffs,
            orderingOnly: warm.stats.ttOrderingOnly,
            usefulShare: share(warm.stats),
          },
          successive: {
            nodes: successive.stats.nodes,
            positionHits: successive.stats.ttPositionHits,
            scoreReuses: successive.stats.ttScoreReuses,
            cutoffs: successive.stats.ttCutoffs,
            orderingOnly: successive.stats.ttOrderingOnly,
            usefulShare: share(successive.stats),
          },
          afterMove: {
            nodes: movedWarm.stats.nodes,
            coldNodes: movedCold.stats.nodes,
            positionHits: movedWarm.stats.ttPositionHits,
            scoreReuses: movedWarm.stats.ttScoreReuses,
            cutoffs: movedWarm.stats.ttCutoffs,
            orderingOnly: movedWarm.stats.ttOrderingOnly,
            usefulShare: share(movedWarm.stats),
          },
        })
      }
      console.log('BENCH_TT_REUSE=' + JSON.stringify(rows))
      expect(rows.length).toBe(fixtures.length)
    },
    120000
  )
})
