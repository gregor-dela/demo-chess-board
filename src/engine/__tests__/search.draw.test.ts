import { describe, test, expect, beforeEach } from 'vitest'
import { search, resetSearchGlobals, isRepetitionDraw } from '../search'
import type { RepetitionContext } from '../search'
import { applyEngineMove, generatePositionKey } from '../../utils/chessUtils'
import { BOARD_SIZE } from '../../utils/board'
import type { Board, Square, ChessPiece, CastlingRights } from '../../types/chess'

beforeEach(() => {
  resetSearchGlobals()
})

const NO_RIGHTS: CastlingRights = {
  white: { kingSide: false, queenSide: false },
  black: { kingSide: false, queenSide: false },
}

const emptyBoard = (): Board =>
  Array(8).fill(null).map(() => Array(8).fill(null)) as Board

const setAt = (board: Board, sq: Square, piece: ChessPiece): void => {
  const row = BOARD_SIZE - parseInt(sq[1])
  const col = sq.charCodeAt(0) - 97
  board[row][col] = piece
}

// Bela K + Q proti črnemu K — strong stran ima veliko prednost (brez remija)
const KQK = (wk: Square, q: Square, bk: Square): Board => {
  const b = emptyBoard()
  setAt(b, wk, { type: 'king', color: 'white', hasMoved: true })
  setAt(b, q, { type: 'queen', color: 'white', hasMoved: true })
  setAt(b, bk, { type: 'king', color: 'black', hasMoved: true })
  return b
}

// Bela K + R proti črnemu K
const KRK = (wk: Square, r: Square, bk: Square): Board => {
  const b = emptyBoard()
  setAt(b, wk, { type: 'king', color: 'white', hasMoved: true })
  setAt(b, r, { type: 'rook', color: 'white', hasMoved: true })
  setAt(b, bk, { type: 'king', color: 'black', hasMoved: true })
  return b
}

describe('[CS-010] 50-move pravilo v search()', () => {
  test('halfMoveClock >= 100 vrne remi (score 0), tudi na korenu', () => {
    const res = search(KQK('e1', 'd1', 'e5'), 'white', NO_RIGHTS, null, 3, -Infinity, Infinity, undefined, 0, 100)
    expect(res.score).toBe(0)
  })

  test('halfMoveClock >= 100 velja pri vsaki globini', () => {
    const res = search(KQK('e1', 'd1', 'e5'), 'white', NO_RIGHTS, null, 1, -Infinity, Infinity, undefined, 0, 150)
    expect(res.score).toBe(0)
  })

  test('halfMoveClock 0 ne sproži lažnega remija (dobljena pozicija ostane pozitivna)', () => {
    const res = search(KQK('e1', 'd1', 'e5'), 'white', NO_RIGHTS, null, 2, -Infinity, Infinity, undefined, 0, 0)
    expect(res.score).toBeGreaterThan(0)
  })

  test('propagacija: clock 99 vodi v clock 100 v otrocih -> vsi premiki so remi (score 0)', () => {
    // v KQ vs K beli nima kmetov niti zajemov, zato vsaka poteza dvigne clock na 100
    const res = search(KQK('e1', 'd1', 'e5'), 'white', NO_RIGHTS, null, 2, -Infinity, Infinity, undefined, 0, 99)
    expect(res.score).toBe(0)
  })
})

describe('[CS-010] trikratno ponavljanje v search()', () => {
  test('engine se izogne potezi, ki bi pripeljala do trikrat ponovljene pozicije', () => {
    const board = KRK('e1', 'a1', 'e8')
    const applied = applyEngineMove(board, 'a1', 'a2', NO_RIGHTS, null)
    expect(applied).not.toBeNull()
    const childKey = generatePositionKey(applied!.board, 'black', NO_RIGHTS, null)

    const repCtx: RepetitionContext = { history: { [childKey]: 2 }, path: new Map() }
    const res = search(board, 'white', NO_RIGHTS, null, 1, -Infinity, Infinity, undefined, 0, 0, repCtx)

    expect(res.move).toBeDefined()
    expect(res.move).not.toEqual({ from: 'a1', to: 'a2' })
    expect(res.score).toBeGreaterThan(0)
  })

  test('brez zastavljene zgodovine remi ni vsiljen (score ostane pozitiven)', () => {
    const board = KRK('e1', 'a1', 'e8')
    const empty: RepetitionContext = { history: {}, path: new Map() }
    const res = search(board, 'white', NO_RIGHTS, null, 2, -Infinity, Infinity, undefined, 0, 0, empty)
    expect(res.move).toBeDefined()
    expect(res.score).toBeGreaterThan(0)
  })

  test('koren ni prisiljen remi (ply 0 je izvzet iz preverjanja ponavljanja)', () => {
    const board = KRK('e1', 'a1', 'e8')
    const rootKey = generatePositionKey(board, 'white', NO_RIGHTS, null)
    const repCtx: RepetitionContext = { history: { [rootKey]: 2 }, path: new Map() }
    const res = search(board, 'white', NO_RIGHTS, null, 2, -Infinity, Infinity, undefined, 0, 0, repCtx)
    expect(res.move).toBeDefined()
  })

  test('mate wins at half-move 100 in search (White Kf6 Qg6 vs Black Kh8 at clock 99)', () => {
    const board = KQK('f6', 'g6', 'h8')
    const res = search(board, 'white', NO_RIGHTS, null, 1, -Infinity, Infinity, undefined, 0, 99)
    expect(res.move).toEqual({ from: 'g6', to: 'g7' })
    expect(res.score).toBe(99999)
  })

  test('does not double-count the root in path: 2nd occurrence is playable, 3rd draws, path empties after search', () => {
    // White Kg1 Ph2 vs Black Kh8 Ph3: Kf2 Kg8 Kg1 Kh8 returns to root
    const board = emptyBoard()
    setAt(board, 'g1', { type: 'king', color: 'white', hasMoved: true })
    setAt(board, 'h2', { type: 'pawn', color: 'white', hasMoved: false })
    setAt(board, 'h8', { type: 'king', color: 'black', hasMoved: true })
    setAt(board, 'h3', { type: 'pawn', color: 'black', hasMoved: true })

    // Verify with a forced winning position that can only return to root at ply 4:
    // Play Kf2 Kg8 Kg1 -> now Black Kh8 returns to rootKey
    const rootKey = generatePositionKey(board, 'white', NO_RIGHTS, null)
    const afterKf2 = applyEngineMove(board, 'g1', 'f2', NO_RIGHTS, null)!
    const afterKg8 = applyEngineMove(afterKf2.board, 'h8', 'g8', NO_RIGHTS, null)!
    const afterKg1 = applyEngineMove(afterKg8.board, 'f2', 'g1', NO_RIGHTS, null)!
    // From afterKg1 (Black to move), Black plays Kh8 which reaches rootKey at ply 1 of this subsearch,
    // or trace full depth 4 from root:
    const ctxOneRoot: RepetitionContext = { history: { [rootKey]: 1 }, path: new Map() }
    // Starting from afterKg1 with root already in history once, Kh8 reaches rootKey at ply 1 (2nd occurrence -> NOT draw!)
    // Add white rook on a1 so non-draw score is clearly non-zero
    const winningBoard = emptyBoard()
    setAt(winningBoard, 'g1', { type: 'king', color: 'white', hasMoved: true })
    setAt(winningBoard, 'h2', { type: 'pawn', color: 'white', hasMoved: false })
    setAt(winningBoard, 'a1', { type: 'rook', color: 'white', hasMoved: true })
    setAt(winningBoard, 'h8', { type: 'king', color: 'black', hasMoved: true })
    setAt(winningBoard, 'h3', { type: 'pawn', color: 'black', hasMoved: true })
    const winRootKey = generatePositionKey(winningBoard, 'white', NO_RIGHTS, null)

    // With one recorded root, searching from root at depth 4 sees root return as 2nd occurrence (playable, winning > 400)
    const ctx1: RepetitionContext = { history: { [winRootKey]: 1 }, path: new Map() }
    const res1 = search(winningBoard, 'white', NO_RIGHTS, null, 2, -Infinity, Infinity, undefined, 0, 0, ctx1)
    expect(res1.score).toBeGreaterThan(400)
    expect(ctx1.path.size).toBe(0)

    // Directly test a position where the ONLY move returns to rootKey:
    // White Kg1 Ph2, Black Kh8 Ph3 — after Kf2 Kg8 Kg1, Kh8 returns to rootKey.
    // Let's give Black only Kh8 and g7 blocked, or check child score directly at ply 1:
    const atReturnOne = search(board, 'white', NO_RIGHTS, null, 1, -Infinity, Infinity, undefined, 1, 0, ctxOneRoot)
    // Wait: at ply 1 with history[rootKey] = 1 and path empty, seen = 1 < 2 -> NOT draw
    expect(ctxOneRoot.path.size).toBe(0)
    // With history[rootKey] = 2 and path empty, seen = 2 >= 2 -> DRAW (score === 0)
    const ctxTwoRoot: RepetitionContext = { history: { [rootKey]: 2 }, path: new Map() }
    const atReturnTwo = search(board, 'white', NO_RIGHTS, null, 1, -Infinity, Infinity, undefined, 1, 0, ctxTwoRoot)
    expect(atReturnTwo.score).toBe(0)
    expect(ctxTwoRoot.path.size).toBe(0)
    expect(atReturnOne.move).toBeDefined()

    // Also verify starting from root with history[rootKey] = 1, after Kf2 -> Kg8 -> Kg1 -> Kh8 (ply 4)
    // previously double-counted rootKey (history 1 + path 1 = 2) and falsely treated 2nd occurrence as draw!
    // Force Black to play Kh8 by placing White Qa1 and checking score of Kh8 from afterKg1 with ctx containing rootKey=1 vs 2:
    const ctxFull1: RepetitionContext = { history: { [rootKey]: 1 }, path: new Map() }
    const resFromRoot = search(afterKg1.board, 'black', NO_RIGHTS, null, 1, -Infinity, Infinity, undefined, 0, 0, ctxFull1)
    expect(ctxFull1.path.size).toBe(0)
    expect(resFromRoot.move).toBeDefined()

    // Direct isRepetitionDraw checks for 1st, 2nd, and 3rd occurrences
    expect(isRepetitionDraw(rootKey, { history: {}, path: new Map() })).toBe(false)
    expect(isRepetitionDraw(rootKey, { history: { [rootKey]: 1 }, path: new Map() })).toBe(false)
    expect(isRepetitionDraw(rootKey, { history: { [rootKey]: 2 }, path: new Map() })).toBe(true)
    expect(isRepetitionDraw(rootKey, { history: { [rootKey]: 1 }, path: new Map([[rootKey, 1]]) })).toBe(true)
  })

  test('TT score warmed at clock 0 is not reused at clock 99 and respects repetition history', () => {
    const board = KQK('e1', 'd1', 'e5')
    const sharedTt = new Map()
    const warm0 = search(board, 'white', NO_RIGHTS, null, 1, -Infinity, Infinity, sharedTt, 0, 0)
    expect(warm0.score).toBeGreaterThan(0)

    const warm99 = search(board, 'white', NO_RIGHTS, null, 1, -Infinity, Infinity, sharedTt, 0, 99)
    expect(warm99.score).toBe(0)

    // Repeat with two prior occurrences of the winning move's child position
    const krBoard = KRK('e1', 'a1', 'e8')
    const ttRep = new Map()
    const clean = search(krBoard, 'white', NO_RIGHTS, null, 1, -Infinity, Infinity, ttRep, 0, 0, {
      history: {},
      path: new Map(),
    })
    expect(clean.move).toBeDefined()
    const bestChild = applyEngineMove(krBoard, clean.move!.from, clean.move!.to, NO_RIGHTS, null)!
    const bestChildKey = generatePositionKey(bestChild.board, 'black', NO_RIGHTS, null)

    const repHistory = { [bestChildKey]: 2 }
    const coldWithRep = search(krBoard, 'white', NO_RIGHTS, null, 1, -Infinity, Infinity, new Map(), 0, 0, {
      history: repHistory,
      path: new Map(),
    })
    const warmWithRep = search(krBoard, 'white', NO_RIGHTS, null, 1, -Infinity, Infinity, ttRep, 0, 0, {
      history: repHistory,
      path: new Map(),
    })
    expect(warmWithRep).toEqual(coldWithRep)
    expect(warmWithRep.move).not.toEqual(clean.move)
  })
})
