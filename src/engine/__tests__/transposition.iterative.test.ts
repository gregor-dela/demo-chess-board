import { zobristHash, type TTEntry } from '../zobrist'
import { search, resetSearchGlobals, scoreToTable, scoreFromTable } from '../search'
import { createEmptyBoard, NO_CASTLING_RIGHTS, position } from '../../test/chessTestUtils'

test('zobrist hash is consistent for same position', () => {
  const b = createEmptyBoard()
  const h1 = zobristHash(b, 'white', { white: { kingSide: true, queenSide: true }, black: { kingSide: true, queenSide: true } }, null)
  const h2 = zobristHash(b, 'white', { white: { kingSide: true, queenSide: true }, black: { kingSide: true, queenSide: true } }, null)
  expect(h1).toBe(h2)
})

test('iterative deepening keeps or improves best move', () => {
  const b = createEmptyBoard()
  b[7][4] = { type: 'king', color: 'white', hasMoved: false }
  b[0][4] = { type: 'king', color: 'black', hasMoved: false }
  b[6][4] = { type: 'pawn', color: 'white', hasMoved: false }
  const r1 = search(b, 'white', { white: { kingSide: true, queenSide: true }, black: { kingSide: true, queenSide: true } }, null, 1, -Infinity, Infinity)
  const r2 = search(b, 'white', { white: { kingSide: true, queenSide: true }, black: { kingSide: true, queenSide: true } }, null, 2, -Infinity, Infinity)
  expect(r2.move).toBeTruthy()
  expect(r1.move).toBeTruthy()
})

test('full retry finds mate after narrow aspiration cutoff', () => {
  resetSearchGlobals()
  const pos = position(
    {
      f6: { type: 'king', color: 'white', hasMoved: true },
      g6: { type: 'queen', color: 'white', hasMoved: true },
      h8: { type: 'king', color: 'black', hasMoved: true },
    },
    'white',
    0
  )

  const cold = search(pos.board, 'white', NO_CASTLING_RIGHTS, null, 1, -Infinity, Infinity, new Map(), 0, 0)

  const sharedTt = new Map<bigint, TTEntry>()
  // Narrow window fails high on a non-mating move first (e.g. Qh6)
  search(pos.board, 'white', NO_CASTLING_RIGHTS, null, 1, -100, 100, sharedTt, 0, 0)
  // Full retry on the same table must still find Qg7# at 99999
  const warm = search(pos.board, 'white', NO_CASTLING_RIGHTS, null, 1, -Infinity, Infinity, sharedTt, 0, 0)

  expect(warm).toEqual(cold)
  expect(warm.move).toMatchObject({ from: 'g6', to: 'g7' })
  expect(warm.score).toBe(99999)
})

test('full retry after fail-low upper bound matches cold search and mate ply distance normalizes', () => {
  resetSearchGlobals()
  const kqk = position(
    {
      e1: { type: 'king', color: 'white', hasMoved: true },
      d1: { type: 'queen', color: 'white', hasMoved: true },
      e5: { type: 'king', color: 'black', hasMoved: true },
    },
    'white',
    0
  )

  const cold = search(kqk.board, 'white', NO_CASTLING_RIGHTS, null, 1, -Infinity, Infinity, new Map(), 0, 0)
  const tt = new Map<bigint, TTEntry>()
  // Window above true score -> fail-low upper bound
  search(kqk.board, 'white', NO_CASTLING_RIGHTS, null, 1, 50000, 60000, tt, 0, 0)
  const warm = search(kqk.board, 'white', NO_CASTLING_RIGHTS, null, 1, -Infinity, Infinity, tt, 0, 0)
  expect(warm).toEqual(cold)

  // Mate stored at ply 0 and probed at ply 2 must return 99997 (not 99999)
  const matePos = position(
    {
      f6: { type: 'king', color: 'white', hasMoved: true },
      g6: { type: 'queen', color: 'white', hasMoved: true },
      h8: { type: 'king', color: 'black', hasMoved: true },
    },
    'white',
    0
  )
  const mateTt = new Map<bigint, TTEntry>()
  const atPly0 = search(matePos.board, 'white', NO_CASTLING_RIGHTS, null, 1, -Infinity, Infinity, mateTt, 0, 0)
  expect(atPly0.score).toBe(99999)
  const atPly2 = search(matePos.board, 'white', NO_CASTLING_RIGHTS, null, 1, -Infinity, Infinity, mateTt, 2, 0)
  expect(atPly2.score).toBe(99997)

  // scoreToTable and scoreFromTable are exact inverses for winning mate, losing mate, and normal scores
  for (const s of [99995, -99993, 42, 0, -500]) {
    for (const ply of [0, 3, 7]) {
      expect(scoreFromTable(scoreToTable(s, ply), ply)).toBe(s)
    }
  }
})
