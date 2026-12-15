import { vi } from 'vitest'
import { Board, PieceColor, CastlingRights, Square } from '../../types/chess'
import { search, quiescence, type RepetitionContext } from '../search'
import { MATE } from '../mate'
import { evaluate } from '../evaluation'
import { createInitialBoard, createInitialCastlingRights } from '../../utils/chessUtils'
import { getCoordinatesFromSquare, getSquareFromCoordinates } from '../../utils/board'
import { getTacticalTargets, getValidMoves, isEnPassantMove } from '../../utils/moveValidation'
import { KIWIPETE_FEN, parseFen, position } from '../../test/chessTestUtils'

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
    expect(res.score).toBe(-(MATE - 2))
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

  test('quiescence avoids legality probes on quiet moves when no tactical moves exist', () => {
    const initial = createInitialBoard()
    const rights = createInitialCastlingRights()
    const mapSpy = vi.spyOn(initial, 'map')
    try {
      quiescence(initial, 'white', rights, null, -Infinity, Infinity, 0, 0)
      // hasAnyLegalMoves checks the first piece with legal moves (a2 pawn -> 2 probes);
      // tactical capture generation must run 0 legality probes on the 20 quiet moves.
      expect(mapSpy.mock.calls.length).toBeLessThanOrEqual(2)
    } finally {
      mapSpy.mockRestore()
    }
  })

  test('tactical targets match filtered legal moves across perft, en passant, pins, promotions, and discovered checks', () => {
    const collectAll = (
      board: Board,
      turn: PieceColor,
      rights: CastlingRights,
      ep: Square | null
    ) => {
      const actual: Array<{ from: Square; targets: Square[] }> = []
      const reference: Array<{ from: Square; targets: Square[] }> = []
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = board[r][c]
          if (!p || p.color !== turn) continue
          const from = getSquareFromCoordinates(r, c)
          const promoRow = turn === 'white' ? 0 : 7
          const ref = getValidMoves(board, from, turn, rights, ep).filter((to) => {
            const [tr, tc] = getCoordinatesFromSquare(to)
            const target = board[tr][tc]
            const isCap = !!(target && target.color !== turn)
            const isPromo = p.type === 'pawn' && tr === promoRow
            const isEp = !!(p.type === 'pawn' && ep && isEnPassantMove(board, from, to, ep))
            return isCap || isPromo || isEp
          })
          const act = getTacticalTargets(board, from, turn, rights, ep)
          actual.push({ from, targets: act })
          reference.push({ from, targets: ref })
        }
      }
      expect(actual).toEqual(reference)
    }

    // 1. Initial position (quiet)
    collectAll(createInitialBoard(), 'white', createInitialCastlingRights(), null)

    // 2. Kiwipete (complex tactical + castling + promotions + captures)
    const kiwi = parseFen(KIWIPETE_FEN)
    collectAll(kiwi.board, kiwi.turn, kiwi.rights, kiwi.enPassant)

    // 3. Legal en passant + horizontal pin en passant
    const legalEp = position(
      {
        e1: { type: 'king', color: 'white', hasMoved: true },
        e8: { type: 'king', color: 'black', hasMoved: true },
        e5: { type: 'pawn', color: 'white', hasMoved: true },
        d5: { type: 'pawn', color: 'black', hasMoved: true },
      },
      'white',
      0
    )
    collectAll(legalEp.board, 'white', NO_RIGHTS, 'd6')

    const pinnedEp = position(
      {
        a5: { type: 'king', color: 'white', hasMoved: true },
        h5: { type: 'rook', color: 'black', hasMoved: true },
        e5: { type: 'pawn', color: 'white', hasMoved: true },
        d5: { type: 'pawn', color: 'black', hasMoved: true },
        e8: { type: 'king', color: 'black', hasMoved: true },
      },
      'white',
      0
    )
    collectAll(pinnedEp.board, 'white', NO_RIGHTS, 'd6')

    // 4. Pinned capture + quiet promotion + capture promotion + discovered check
    const promoAndPin = position(
      {
        e1: { type: 'king', color: 'white', hasMoved: true },
        e8: { type: 'king', color: 'black', hasMoved: true },
        e4: { type: 'bishop', color: 'white', hasMoved: true }, // pinned to e1 by e7 rook? put rook on e7
        e7: { type: 'rook', color: 'black', hasMoved: true },
        d5: { type: 'knight', color: 'black', hasMoved: true },
        a7: { type: 'pawn', color: 'white', hasMoved: true }, // quiet promo a8 + capture promo b8
        b8: { type: 'rook', color: 'black', hasMoved: true },
        c4: { type: 'bishop', color: 'white', hasMoved: true },
        c1: { type: 'rook', color: 'white', hasMoved: true },
        c7: { type: 'knight', color: 'black', hasMoved: true },
      },
      'white',
      0
    )
    collectAll(promoAndPin.board, 'white', NO_RIGHTS, null)

    // Guard edge cases (invalid square, empty square, wrong color)
    expect(getTacticalTargets(legalEp.board, 'z9' as Square, 'white', NO_RIGHTS, null)).toEqual([])
    expect(getTacticalTargets(legalEp.board, 'a1', 'white', NO_RIGHTS, null)).toEqual([])
    expect(getTacticalTargets(legalEp.board, 'e8', 'white', NO_RIGHTS, null)).toEqual([])
  })
})
