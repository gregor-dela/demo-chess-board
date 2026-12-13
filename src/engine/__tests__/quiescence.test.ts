import { Board, PieceColor, CastlingRights } from '../../types/chess'
import { search, quiescence, type RepetitionContext } from '../search'
import { evaluate } from '../evaluation'

const emptyBoard = (): Board => Array.from({ length: 8 }, () => Array(8).fill(null))
const rc = (sq: string) => [8 - parseInt(sq[1]), sq.charCodeAt(0) - 97]

const place = (b: Board, sq: string, type: string, color: PieceColor) => {
  const [r, c] = rc(sq)
  // @ts-expect-error: test helper constructing piece inline
  b[r][c] = { type, color, hasMoved: false }
}

const NO_RIGHTS: CastlingRights = { white: { kingSide: false, queenSide: false }, black: { kingSide: false, queenSide: false } }

test('quiescence improves score when winning capture exists', () => {
  const b = emptyBoard()
  place(b, 'a1', 'king', 'white')
  place(b, 'h8', 'king', 'black')
  // white queen on d4, black rook hanging on d5
  place(b, 'd4', 'queen', 'white')
  place(b, 'd5', 'rook', 'black')
  const evalStand = evaluate(b, 'white')
  const s0 = search(b, 'white', NO_RIGHTS, null, 0, -Infinity, Infinity)
  expect(s0.score).toBeGreaterThanOrEqual(evalStand)
})

describe('[CS-010] 50-move pravilo v quiescence()', () => {
  test('halfMoveClock >= 100 vrne remi (score 0)', () => {
    const b = emptyBoard()
    place(b, 'a1', 'king', 'white')
    place(b, 'h8', 'king', 'black')
    place(b, 'd4', 'queen', 'white')
    place(b, 'd5', 'rook', 'black')
    const res = quiescence(b, 'white', NO_RIGHTS, null, -Infinity, Infinity, 100)
    expect(res.score).toBe(0)
  })

  test('halfMoveClock pod 100 ne sproži lažnega remija', () => {
    const b = emptyBoard()
    place(b, 'a1', 'king', 'white')
    place(b, 'h8', 'king', 'black')
    place(b, 'd4', 'queen', 'white')
    place(b, 'd5', 'rook', 'black')
    const evalStand = evaluate(b, 'white', 99)
    const res = quiescence(b, 'white', NO_RIGHTS, null, -Infinity, Infinity, 99)
    expect(res.score).toBeGreaterThanOrEqual(evalStand)
  })

  test('zajem resetira halfMoveClock (clock 99 se v otrocih ne prenese naprej)', () => {
    const b = emptyBoard()
    // bela dama d4 lahko zajame črnega topa na d5; po zajemu mora clock pasti na 0,
    // sicer bi otrok (clock 100) vrnil remi in zajem bi bil spregledan
    place(b, 'a1', 'king', 'white')
    place(b, 'd4', 'queen', 'white')
    place(b, 'd5', 'rook', 'black')
    place(b, 'h8', 'king', 'black')
    const evalStand = evaluate(b, 'white', 99)
    const res = quiescence(b, 'white', NO_RIGHTS, null, -Infinity, Infinity, 99)
    expect(res.score).toBeGreaterThan(evalStand)
  })
})

describe('quiescence horizon: terminal positions and forced evasions', () => {
  test('stalemate at depth zero scores 0 (Black Kh8 vs White Kf7 Qg6)', () => {
    const b = emptyBoard()
    place(b, 'f7', 'king', 'white')
    place(b, 'g6', 'queen', 'white')
    place(b, 'h8', 'king', 'black')

    const d0 = search(b, 'black', NO_RIGHTS, null, 0, -Infinity, Infinity)
    const d1 = search(b, 'black', NO_RIGHTS, null, 1, -Infinity, Infinity)
    expect(d0.score).toBe(0)
    expect(d1.score).toBe(0)
  })

  test('mated position at depth zero scores checkmate (White Kf6 Qg7 vs Black Kh8)', () => {
    const b = emptyBoard()
    place(b, 'f6', 'king', 'white')
    place(b, 'g7', 'queen', 'white')
    place(b, 'h8', 'king', 'black')

    const res = quiescence(b, 'black', NO_RIGHTS, null, -Infinity, Infinity, 0, 2)
    expect(res.score).toBe(-(100000 - 2))
  })

  test('checking capture with a quiet king escape searches legal evasions instead of stand-pat', () => {
    // White Rd1 captures hanging Black Nd8+ (check); Black Kh8 only has quiet escape Kg7/Kh7 (no captures)
    const b = emptyBoard()
    place(b, 'a1', 'king', 'white')
    place(b, 'd1', 'rook', 'white')
    place(b, 'd8', 'knight', 'black')
    place(b, 'h8', 'king', 'black')
    place(b, 'h7', 'pawn', 'black')
    place(b, 'g7', 'pawn', 'black')

    // After Rxd8#, wait — g7/h7 block Black king so Rxd8# IS checkmate!
    const mateRes = quiescence(b, 'white', NO_RIGHTS, null, -Infinity, Infinity, 0, 0)
    expect(mateRes.score).toBeGreaterThan(90000)

    // Remove g7 pawn so Black has quiet king escape Kg7 (not mate, White just wins knight)
    b[1][6] = null
    const escapeCtx: RepetitionContext = { history: {}, path: new Map() }
    const escapeRes = quiescence(b, 'white', NO_RIGHTS, null, -Infinity, Infinity, 0, 0, escapeCtx)
    expect(escapeRes.score).toBeGreaterThan(200)
    expect(escapeRes.score).toBeLessThan(90000)
    expect(escapeCtx.path.size).toBe(0)
  })

  test('capture leaving only kings (K v K) scores 0 for insufficient material', () => {
    const b = emptyBoard()
    place(b, 'e1', 'king', 'white')
    place(b, 'e2', 'rook', 'black')
    place(b, 'e8', 'king', 'black')

    // White Ke1xe2 leaves K v K draw; stand-pat is losing (-500), capture reaches 0
    const res = quiescence(b, 'white', NO_RIGHTS, null, -Infinity, Infinity, 0, 0)
    expect(res.score).toBe(0)
  })

  test('quiet playable leaf with no captures retains its static stand-pat score', () => {
    const b = emptyBoard()
    place(b, 'e1', 'king', 'white')
    place(b, 'a2', 'pawn', 'white')
    place(b, 'e8', 'king', 'black')
    const expected = evaluate(b, 'white', 0)
    const res = quiescence(b, 'white', NO_RIGHTS, null, -Infinity, Infinity, 0, 0)
    expect(res.score).toBe(expected)
  })
})
