import { expect, test } from 'vitest'
import { createEmptyBoard, NO_CASTLING_RIGHTS, parseFen } from '../../test/chessTestUtils'
import { getCoordinatesFromSquare, getSquareFromCoordinates } from '../../utils/board'
import { getValidMoves, isKingInCheck } from '../../utils/moveValidation'
import { rookMateDistance } from '../rookEndgame'
import { evaluate } from '../evaluation'
import { quiescence } from '../search'
import { SearchInterruptedError } from '../searchLimits'
import { proveWins } from './endgameProof'

test('interruption during initialization leaves no partial distances', () => {
  const { board } = parseFen('k7/8/1K6/8/8/8/8/7R w - - 0 1')
  let now = 0
  expect(() => rookMateDistance(board, 'white', { now: () => ++now, deadline: 1200 }))
    .toThrow(SearchInterruptedError)
  expect(rookMateDistance(board, 'white')).toBe(1)
})

test('only one rook and the two kings qualify', () => {
  for (const rank of ['4K3', '2R1K2R', '2R1K2p', '2Q1K3']) {
    const { board } = parseFen(`k7/8/8/8/8/8/8/${rank} w - - 0 1`)
    expect(rookMateDistance(board, 'white')).toBeUndefined()
  }
})

test('a rook that can still castle stays on the normal evaluation path', () => {
  const { board, turn, rights } = parseFen('k7/8/8/8/8/8/8/4K2R w K - 0 1')
  expect(quiescence(board, turn, rights, null, -Infinity, Infinity).score).toBe(evaluate(board, turn))
})

test('a lone king can draw by capturing an unguarded rook', () => {
  const { board } = parseFen('k7/1R6/8/8/8/8/8/7K b - - 0 1')
  expect(rookMateDistance(board, 'black')).toBe(0)
  expect(quiescence(board, 'black', NO_CASTLING_RIGHTS, null, -Infinity, Infinity).score).toBe(0)
})

test('the 50-move limit includes a mate on the final ply, for either side to move', () => {
  const { board } = parseFen('8/6k1/8/8/8/K7/8/5R2 w - - 0 1')
  for (const turn of ['white', 'black'] as const) {
    const sign = turn === 'white' ? 1 : -1
    const distance = rookMateDistance(board, turn)! * sign
    expect(distance).toBeGreaterThan(1)
    const score = (clock: number) =>
      quiescence(board, turn, NO_CASTLING_RIGHTS, null, -Infinity, Infinity, clock, 2).score
    expect(score(100 - distance)).toBe(sign * (100000 - distance - 2))
    expect(score(101 - distance)).toBe(0)
  }
})

// Independently enumerate the unreflected board. The test proof gives the
// attacker's distance. Derive defender distances with the app's legal moves.
test.runIf(import.meta.env.MODE === 'benchmark')('cross-checks every legal KRK placement', () => {
  const mateIn = proveWins('rook')
  const board = createEmptyBoard()
  const put = (square: number, piece: typeof board[number][number]) => {
    board[square >> 3][square & 7] = piece
  }
  const lone = { color: 'black', type: 'king', hasMoved: true } as const
  let attacks = 0, defenses = 0
  for (let k = 0; k < 64; k++) {
    put(k, { color: 'white', type: 'king', hasMoved: true })
    for (let r = 0; r < 64; r++) {
      if (r === k) continue
      put(r, { color: 'white', type: 'rook', hasMoved: true })
      for (let b = 0; b < 64; b++) {
        if (b === k || b === r) continue
        put(b, lone)
        if (!isKingInCheck(board, 'white')) {
          if (!isKingInCheck(board, 'black')) {
            const expected = 2 * mateIn(board, 'white') - 1
            if (rookMateDistance(board, 'white') !== expected) throw new Error(`Attack ${k}/${r}/${b}`)
            attacks++
          }
          const from = getSquareFromCoordinates(b >> 3, b & 7)
          const replies = getValidMoves(board, from, 'black', NO_CASTLING_RIGHTS)
          put(b, null)
          let longest = 0
          for (const to of replies) {
            const [row, col] = getCoordinatesFromSquare(to)
            const target = row * 8 + col
            if (target === r) {
              longest = 0
              break
            }
            put(target, lone)
            longest = Math.max(longest, 2 * mateIn(board, 'white'))
            put(target, null)
          }
          put(b, lone)
          if (rookMateDistance(board, 'black') !== -longest) throw new Error(`Defense ${k}/${r}/${b}`)
          defenses++
        }
        put(b, null)
      }
      put(r, null)
    }
    put(k, null)
  }
  expect(attacks).toBe(175168)
  expect(defenses).toBe(223944)
  console.log('KRK_VERIFIED=' + JSON.stringify({ attacks, defenses }))
}, 120000)
