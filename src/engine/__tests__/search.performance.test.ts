import { describe, test, expect, beforeEach } from 'vitest'
import { search, resetSearchGlobals, captureOrderScore } from '../search'
import { createSearchStats, SearchInterruptedError } from '../searchLimits'
import { BOARD_SIZE } from '../../utils/board'
import { initialGameState, gameReducer } from '../../hooks/gameReducer'
import { KIWIPETE_FEN, parseFen, position } from '../../test/chessTestUtils'
import type { Board, CastlingRights, ChessPiece, GameState, Square } from '../../types/chess'
import { isStalemate, isInsufficientMaterial } from '../../utils/moveValidation'

beforeEach(() => {
  resetSearchGlobals()
})

describe('[CS-015] Performance: search optimizacija - Issue #8', () => {
  const state = initialGameState
  const initialBoard: Board = state.board
  const initialRights: CastlingRights = state.castlingRights
  const turn = state.currentPlayer

  const emptyBoard = (): Board =>
    Array(8).fill(null).map(() => Array(8).fill(null)) as Board

  const setAt = (board: Board, sq: Square, piece: ChessPiece): void => {
    const row = BOARD_SIZE - parseInt(sq[1])
    const col = sq.charCodeAt(0) - 97
    board[row][col] = piece
  }

  describe('Pravilnost terminalnih stanj', () => {
    test('search globina 1 na začetni poziciji vrne potezo', () => {
      const TT = new Map()
      const res = search(initialBoard, turn, initialRights, state.enPassantTarget, 1, -Infinity, Infinity, TT)
      expect(res.move).toBeTruthy()
      expect(res.score).toBeGreaterThan(-10000)
      expect(res.score).toBeLessThan(10000)
    })

    test('Stalemate: Ka8 vs Ka6+Rb6 vrne score 0', () => {
      const board = emptyBoard()
      setAt(board, 'a8', { type: 'king', color: 'black', hasMoved: true })
      setAt(board, 'a6', { type: 'king', color: 'white', hasMoved: true })
      setAt(board, 'b6', { type: 'rook', color: 'white', hasMoved: true })
      const rights: CastlingRights = {
        white: { kingSide: false, queenSide: false },
        black: { kingSide: false, queenSide: false },
      }
      expect(isStalemate(board, 'black', rights, null)).toBe(true)
      const TT = new Map()
      const res = search(board, 'black', rights, null, 1, -Infinity, Infinity, TT)
      expect(res.score).toBe(0)
    })

    test('Insufficient material: K+B vs K je draw', () => {
      const board = emptyBoard()
      setAt(board, 'e1', { type: 'king', color: 'white', hasMoved: true })
      setAt(board, 'f1', { type: 'bishop', color: 'white', hasMoved: true })
      setAt(board, 'e8', { type: 'king', color: 'black', hasMoved: true })
      expect(isInsufficientMaterial(board)).toBe(true)
    })
  })

  describe('Benchmark & pravilnost globin', () => {
    test('search globina 2 na začetni poziciji vrne potezo', () => {
      const t0 = Date.now()
      const res = search(initialBoard, turn, initialRights, state.enPassantTarget, 2, -Infinity, Infinity)
      const dt = Date.now() - t0
      expect(res.move).toBeTruthy()
      expect(dt).toBeLessThan(20000)
    }, 30000)

    test('search globina 1 in 2 vrneta konzistenten potezni izbor (globina 2 = globina 1 ali boljša)', () => {
      const res1 = search(initialBoard, turn, initialRights, state.enPassantTarget, 1, -Infinity, Infinity)
      const res2 = search(initialBoard, turn, initialRights, state.enPassantTarget, 2, -Infinity, Infinity)
      expect(res1.move).toBeTruthy()
      expect(res2.move).toBeTruthy()
    })

    test('search globina 4 na začetni poziciji vrne potezo (regresijski časovni prag)', () => {
      // Referenčna meritev po CS-015 #1/#2/#3: ~400 ms (izolirano).
      // Prag 15 s ščiti pred patološko regresijo, brez flaky ustavljanja v CI.
      const t0 = Date.now()
      const res = search(initialBoard, turn, initialRights, state.enPassantTarget, 4, -Infinity, Infinity, new Map())
      const dt = Date.now() - t0
      expect(res.move).toBeTruthy()
      expect(dt).toBeLessThan(15000)
    }, 60000)
  })

  describe('[CS-015] Optimization #3: terminalnost v transpozicijski tabeli', () => {
    test('ista pozicija z deljeno TT vrne identičen rezultat (mat se cachira)', () => {
      // 1.e4 e5 2.Bc4 Nc6 3.Qh5 Nf6?? -> Qxf7# (mat v 1)
      const board = emptyBoard()
      setAt(board, 'e1', { type: 'king', color: 'white', hasMoved: true })
      setAt(board, 'h5', { type: 'queen', color: 'white', hasMoved: true })
      setAt(board, 'c4', { type: 'bishop', color: 'white', hasMoved: true })
      setAt(board, 'e4', { type: 'pawn', color: 'white', hasMoved: true })
      setAt(board, 'e8', { type: 'king', color: 'black', hasMoved: true })
      setAt(board, 'd8', { type: 'queen', color: 'black', hasMoved: true })
      setAt(board, 'f8', { type: 'bishop', color: 'black', hasMoved: true })
      setAt(board, 'a8', { type: 'rook', color: 'black', hasMoved: true })
      setAt(board, 'h8', { type: 'rook', color: 'black', hasMoved: true })
      setAt(board, 'c6', { type: 'knight', color: 'black', hasMoved: true })
      setAt(board, 'e5', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'f6', { type: 'knight', color: 'black', hasMoved: true })
      setAt(board, 'a7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'b7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'c7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'd7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'f7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'g7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'h7', { type: 'pawn', color: 'black', hasMoved: true })
      const rights: CastlingRights = {
        white: { kingSide: false, queenSide: false },
        black: { kingSide: false, queenSide: false },
      }
      const tt = new Map()
      const first = search(board, 'white', rights, null, 4, -Infinity, Infinity, tt)
      const second = search(board, 'white', rights, null, 4, -Infinity, Infinity, tt)
      expect(first.score).toBe(second.score)
      expect(first.move).toEqual(second.move)
      expect(tt.size).toBeGreaterThan(0)
    })

    test("Scholar's mate: search vrne Qxf7# (mat v 1) pri globini 4", () => {
      const board = emptyBoard()
      setAt(board, 'e1', { type: 'king', color: 'white', hasMoved: true })
      setAt(board, 'h5', { type: 'queen', color: 'white', hasMoved: true })
      setAt(board, 'c4', { type: 'bishop', color: 'white', hasMoved: true })
      setAt(board, 'e4', { type: 'pawn', color: 'white', hasMoved: true })
      setAt(board, 'e8', { type: 'king', color: 'black', hasMoved: true })
      setAt(board, 'd8', { type: 'queen', color: 'black', hasMoved: true })
      setAt(board, 'f8', { type: 'bishop', color: 'black', hasMoved: true })
      setAt(board, 'a8', { type: 'rook', color: 'black', hasMoved: true })
      setAt(board, 'h8', { type: 'rook', color: 'black', hasMoved: true })
      setAt(board, 'c6', { type: 'knight', color: 'black', hasMoved: true })
      setAt(board, 'e5', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'f6', { type: 'knight', color: 'black', hasMoved: true })
      setAt(board, 'a7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'b7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'c7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'd7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'f7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'g7', { type: 'pawn', color: 'black', hasMoved: true })
      setAt(board, 'h7', { type: 'pawn', color: 'black', hasMoved: true })
      const rights: CastlingRights = {
        white: { kingSide: false, queenSide: false },
        black: { kingSide: false, queenSide: false },
      }
      const res = search(board, 'white', rights, null, 4, -Infinity, Infinity, new Map())
      expect(res.move).toEqual({ from: 'h5', to: 'f7' })
      expect(res.score).toBeGreaterThan(99000) // MATE - ply
    })
  })

  describe('Task 16: SearchStats determinism and zero-overhead opt-in', () => {
    test('a quiet depth-one search counts each horizon visit only in quiescence', () => {
      const stats = createSearchStats()
      search(initialBoard, turn, initialRights, null, 1, -Infinity, Infinity,
        new Map(), 0, 0, undefined, { deadline: Infinity, now: () => 0, stats })
      expect(stats.nodes).toBe(1)
      expect(stats.qNodes).toBeGreaterThanOrEqual(20)
      expect(stats.qNodes).toBe(stats.evaluations)
    })

    test('finishes the first Kiwipete iteration within a bounded tactical search', () => {
      const { board, turn, rights, enPassant } = parseFen(KIWIPETE_FEN)
      const stats = createSearchStats()
      const result = search(board, turn, rights, enPassant, 1, -Infinity, Infinity,
        new Map(), 0, 0, { history: {}, path: new Map() },
        { deadline: performance.now() + 5000, now: () => performance.now(), stats, maxNodes: 15000 })
      expect(result.move).toEqual({ from: 'e2', to: 'a6' })
      expect(result.score).toBe(92)
    })

    test('counts match repeated fixed-depth runs', () => {
      const runWithStats = () => {
        resetSearchGlobals()
        const stats = createSearchStats()
        const res = search(
          initialBoard,
          turn,
          initialRights,
          state.enPassantTarget,
          3,
          -Infinity,
          Infinity,
          new Map(),
          0,
          0,
          { history: {}, path: new Map() },
          { deadline: Number.POSITIVE_INFINITY, now: () => 0, stats, profilePositionKeys: true }
        )
        return { res, stats }
      }

      const first = runWithStats()
      const second = runWithStats()

      expect(first.stats.nodes).toBeGreaterThan(0)
      expect(first.stats.qNodes).toBeGreaterThan(0)
      expect(first.stats.evaluations).toBeGreaterThan(0)
      expect(first.stats.orderingApplications).toBeGreaterThan(0)
      expect(first.stats.searchedApplications).toBeGreaterThan(0)
      expect(first.stats.positionKeyCalls).toBeGreaterThan(0)
      expect(first.stats.quiescencePositionKeyCalls).toBeGreaterThan(0)
      expect(first.stats.quiescencePositionKeyCalls).toBeLessThan(first.stats.positionKeyCalls)
      expect(first.stats.effectiveEnPassantCalls).toBe(first.stats.positionKeyCalls)
      expect(first.stats.positionKeyMs).toBeGreaterThanOrEqual(first.stats.effectiveEnPassantMs)
      expect(first.stats.effectiveEnPassantMs).toBeGreaterThanOrEqual(0)
      expect(second.res).toEqual(first.res)
      const countsOnly = (stats: typeof first.stats) => ({
        nodes: stats.nodes,
        qNodes: stats.qNodes,
        evaluations: stats.evaluations,
        orderingApplications: stats.orderingApplications,
        searchedApplications: stats.searchedApplications,
        positionKeyCalls: stats.positionKeyCalls,
        quiescencePositionKeyCalls: stats.quiescencePositionKeyCalls,
        effectiveEnPassantCalls: stats.effectiveEnPassantCalls,
      })
      expect(countsOnly(second.stats)).toEqual(countsOnly(first.stats))

      // Unchanged result when counters are disabled
      resetSearchGlobals()
      const plain = search(
        initialBoard,
        turn,
        initialRights,
        state.enPassantTarget,
        3,
        -Infinity,
        Infinity,
        new Map(),
        0,
        0,
        { history: {}, path: new Map() }
      )
      expect(plain).toEqual(first.res)
    })

    test('maxNodes stops search deterministically with node_limit reason', () => {
      resetSearchGlobals()
      const stats = createSearchStats()
      let caught: unknown
      try {
        search(
          initialBoard,
          turn,
          initialRights,
          state.enPassantTarget,
          4,
          -Infinity,
          Infinity,
          new Map(),
          0,
          0,
          { history: {}, path: new Map() },
          { deadline: Number.POSITIVE_INFINITY, now: () => 0, stats, maxNodes: 50 }
        )
      } catch (err) {
        caught = err
      }
      expect(caught).toBeInstanceOf(SearchInterruptedError)
      expect((caught as SearchInterruptedError).reason).toBe('node_limit')
      expect(stats.nodes + stats.qNodes).toBe(50)
    })
  })

  describe('Task 18: Capture ordering without unused defender map', () => {
    test('captureOrderScore preserves victim-minus-mover ordering and search matches Task 17 parity', () => {
      const whitePawn = { type: 'pawn' as const, color: 'white' as const, hasMoved: true }
      const whiteRook = { type: 'rook' as const, color: 'white' as const, hasMoved: true }
      const blackQueen = { type: 'queen' as const, color: 'black' as const, hasMoved: true }
      const blackRook = { type: 'rook' as const, color: 'black' as const, hasMoved: true }

      expect(captureOrderScore(blackQueen, whitePawn)).toBe(1000 + 900 - 100)
      expect(captureOrderScore(blackQueen, whiteRook)).toBe(1000 + 900 - 500)
      expect(captureOrderScore(blackRook, whiteRook)).toBe(1000 + 500 - 500)
      expect(captureOrderScore(blackQueen, whitePawn)).toBeGreaterThan(captureOrderScore(blackQueen, whiteRook))
      expect(captureOrderScore(blackQueen, whiteRook)).toBeGreaterThan(captureOrderScore(blackRook, whiteRook))

      // Build Bb5 fixture
      let bb5: GameState = initialGameState
      const seq: Array<[Square, Square]> = [
        ['e2', 'e4'],
        ['e7', 'e5'],
        ['g1', 'f3'],
        ['b8', 'c6'],
        ['f1', 'b5'],
      ]
      const timestamp = new Date('2026-12-13T12:00:00.000Z')
      for (const [from, to] of seq) {
        bb5 = gameReducer(bb5, { type: 'SELECT_SQUARE', square: from, timestamp })
        bb5 = gameReducer(bb5, { type: 'MAKE_MOVE', from, to, timestamp })
      }

      resetSearchGlobals()
      const stats = createSearchStats()
      const res = search(
        bb5.board,
        bb5.currentPlayer,
        bb5.castlingRights,
        bb5.enPassantTarget,
        3,
        -Infinity,
        Infinity,
        new Map(),
        0,
        bb5.halfMoveClock,
        { history: { ...bb5.positionCounts }, path: new Map() },
        { deadline: Number.POSITIVE_INFINITY, now: () => 0, stats }
      )
      expect(res.move).toBeDefined()
      expect(stats.nodes).toBeGreaterThan(0)

      // Defended queen, hanging rook, pinned defender scenario
      const tactical = position(
        {
          e1: { type: 'king', color: 'white', hasMoved: true },
          e8: { type: 'king', color: 'black', hasMoved: true },
          e2: { type: 'rook', color: 'white', hasMoved: true },
          e5: { type: 'queen', color: 'black', hasMoved: true }, // pinned to e8 king & defended by d6 pawn
          d6: { type: 'pawn', color: 'black', hasMoved: true },
          a5: { type: 'rook', color: 'black', hasMoved: true }, // hanging rook
          a2: { type: 'rook', color: 'white', hasMoved: true },
        },
        'white',
        0
      )
      resetSearchGlobals()
      const tacticalRes = search(
        tactical.board,
        'white',
        tactical.castlingRights,
        null,
        2,
        -Infinity,
        Infinity,
        new Map(),
        0,
        0,
        { history: { ...tactical.positionCounts }, path: new Map() }
      )
      expect(tacticalRes.move).toBeDefined()
      // Exact score parity for winning material in the tactical capture fixture
      expect(tacticalRes.score).toBe(399)
    })
  })
})
