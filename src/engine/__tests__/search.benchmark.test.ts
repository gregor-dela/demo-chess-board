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
import { createInitialBoard, createInitialCastlingRights, generatePositionKey } from '../../utils/chessUtils'
import { KIWIPETE_FEN, NO_CASTLING_RIGHTS, parseFen, position } from '../../test/chessTestUtils'
import type { AiProgress, Board, CastlingRights, GameState, PieceColor, Square } from '../../types/chess'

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
})
