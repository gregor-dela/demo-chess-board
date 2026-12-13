import { describe, test, expect, afterEach, vi } from 'vitest'
import {
  applyMoveToState,
  undoMoveInState,
  redoMoveInState,
  createMoveFromState,
} from '../moveStateHelpers'
import { gameReducer, initialGameState } from '../gameReducer'
import type { GameState, PieceType, Square } from '../../types/chess'
import { createEmptyBoard, setPiece, baseGameState, getPiece } from '../../test/chessTestUtils'
import { applyEngineMove, generatePositionKey } from '../../utils/chessUtils'

// Apply a move described only by coordinates (mirrors the reducer public path).
const play = (state: GameState, from: Square, to: Square, promotion?: PieceType): GameState => {
  const move = createMoveFromState(state, from, to, promotion)
  if (!move) throw new Error(`No move record for ${from}-${to}`)
  return applyMoveToState(state, move)
}

const keyOf = (state: GameState): string =>
  generatePositionKey(state.board, state.currentPlayer, state.castlingRights, state.enPassantTarget)

const pawnBoard = (): GameState => {
  const board = createEmptyBoard()
  setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
  setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
  setPiece(board, 'e2', { type: 'pawn', color: 'white', hasMoved: false })
  setPiece(board, 'e7', { type: 'pawn', color: 'black', hasMoved: false })
  setPiece(board, 'g8', { type: 'knight', color: 'black', hasMoved: false })
  return baseGameState({ board })
}

describe('createMoveFromState', () => {
  test('returns null when the source square is empty', () => {
    expect(createMoveFromState(pawnBoard(), 'e4', 'e5')).toBeNull()
  })

  test('captures the pre-move state needed for undo', () => {
    const state = pawnBoard()
    const move = createMoveFromState(state, 'e2', 'e4')
    expect(move).not.toBeNull()
    expect(move!.from).toBe('e2')
    expect(move!.to).toBe('e4')
    expect(move!.piece.type).toBe('pawn')
    expect(move!.prevHasMoved).toBe(false)
    expect(move!.prevCastlingRights).toEqual(state.castlingRights)
    expect(move!.prevEnPassantTarget).toBeNull()
    expect(move!.captured).toBeUndefined()
  })

  test('resolves the captured pawn for an en passant move', () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
    setPiece(board, 'e5', { type: 'pawn', color: 'white', hasMoved: true })
    setPiece(board, 'd5', { type: 'pawn', color: 'black', hasMoved: true })
    const state = baseGameState({ board, enPassantTarget: 'd6' })

    const move = createMoveFromState(state, 'e5', 'd6')
    expect(move!.isEnPassant).toBe(true)
    expect(move!.enPassantCaptureSquare).toBe('d5')
    expect(move!.captured?.color).toBe('black')
  })
})

describe('applyMoveToState', () => {
  test('moves the piece, toggles the player, records SAN and clears redo history', () => {
    const state = pawnBoard()
    const after = play(state, 'e2', 'e4')

    expect(getPiece(after.board, 'e4')?.type).toBe('pawn')
    expect(getPiece(after.board, 'e4')?.hasMoved).toBe(true)
    expect(getPiece(after.board, 'e2')).toBeNull()
    expect(after.currentPlayer).toBe('black')
    expect(after.enPassantTarget).toBe('e3')
    expect(after.halfMoveClock).toBe(0)
    expect(after.moveHistory).toHaveLength(1)
    expect(after.moveHistory[0].notation).toBe('e4')
    expect(after.redoHistory).toHaveLength(0)
  })

  test('captures an enemy piece', () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
    setPiece(board, 'e4', { type: 'pawn', color: 'white', hasMoved: true })
    setPiece(board, 'd5', { type: 'pawn', color: 'black', hasMoved: true })
    const state = baseGameState({ board })

    const after = play(state, 'e4', 'd5')
    expect(getPiece(after.board, 'd5')?.color).toBe('white')
    expect(after.moveHistory[0].captured?.color).toBe('black')
    expect(after.halfMoveClock).toBe(0)
  })

  test('applies en passant by removing the pawn behind the target square', () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
    setPiece(board, 'e5', { type: 'pawn', color: 'white', hasMoved: true })
    setPiece(board, 'd5', { type: 'pawn', color: 'black', hasMoved: true })
    const state = baseGameState({ board, enPassantTarget: 'd6' })

    const after = play(state, 'e5', 'd6')
    expect(getPiece(after.board, 'd6')?.color).toBe('white')
    expect(getPiece(after.board, 'd5')).toBeNull()
    expect(getPiece(after.board, 'e5')).toBeNull()
    expect(after.enPassantTarget).toBeNull()
  })

  test('applies castling with the rook move and updated rights', () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(board, 'h1', { type: 'rook', color: 'white', hasMoved: false })
    setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
    const state = baseGameState({ board })

    const after = play(state, 'e1', 'g1')
    expect(getPiece(after.board, 'g1')?.type).toBe('king')
    expect(getPiece(after.board, 'f1')?.type).toBe('rook')
    expect(getPiece(after.board, 'h1')).toBeNull()
    expect(after.castlingRights.white.kingSide).toBe(false)
    expect(after.castlingRights.white.queenSide).toBe(false)
    expect(after.moveHistory[0].notation).toBe('O-O')
  })

  test('applies promotion by replacing the piece type and resetting the clock', () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(board, 'h6', { type: 'king', color: 'black', hasMoved: false })
    setPiece(board, 'a7', { type: 'pawn', color: 'white', hasMoved: true })
    const state = baseGameState({ board, halfMoveClock: 20 })

    const after = play(state, 'a7', 'a8', 'queen')
    expect(getPiece(after.board, 'a8')?.type).toBe('queen')
    expect(getPiece(after.board, 'a8')?.color).toBe('white')
    expect(getPiece(after.board, 'a7')).toBeNull()
    expect(after.halfMoveClock).toBe(0)
    expect(after.moveHistory[0].notation).toBe('a8=Q')
  })
})

describe('undoMoveInState', () => {
  test('restores the board, hasMoved, clock and position counts', () => {
    const state = pawnBoard()
    const after = play(state, 'e2', 'e4')
    const back = undoMoveInState(after, after.moveHistory[after.moveHistory.length - 1])

    expect(keyOf(back)).toBe(keyOf(state))
    expect(getPiece(back.board, 'e2')?.hasMoved).toBe(false)
    expect(getPiece(back.board, 'e4')).toBeNull()
    expect(back.currentPlayer).toBe('white')
    expect(back.enPassantTarget).toBeNull()
    expect(back.halfMoveClock).toBe(0)
    expect(back.moveHistory).toHaveLength(0)
    expect(back.redoHistory).toHaveLength(1)
  })

  test('restores a captured piece', () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
    setPiece(board, 'e4', { type: 'pawn', color: 'white', hasMoved: true })
    setPiece(board, 'd5', { type: 'pawn', color: 'black', hasMoved: true })
    const state = baseGameState({ board })

    const after = play(state, 'e4', 'd5')
    const back = undoMoveInState(after, after.moveHistory[after.moveHistory.length - 1])
    expect(getPiece(back.board, 'd5')?.color).toBe('black')
    expect(getPiece(back.board, 'e4')?.color).toBe('white')
  })

  test('restores castling rights and both king and rook hasMoved on castling undo', () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(board, 'h1', { type: 'rook', color: 'white', hasMoved: false })
    setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
    const state = baseGameState({ board })

    const after = play(state, 'e1', 'g1')
    const back = undoMoveInState(after, after.moveHistory[after.moveHistory.length - 1])
    expect(getPiece(back.board, 'e1')?.type).toBe('king')
    expect(getPiece(back.board, 'e1')?.hasMoved).toBe(false)
    expect(getPiece(back.board, 'h1')?.type).toBe('rook')
    expect(getPiece(back.board, 'h1')?.hasMoved).toBe(false)
    expect(back.castlingRights.white.kingSide).toBe(true)
    expect(back.castlingRights.white.queenSide).toBe(true)
  })

  test('restores an en passant capture to the pawn behind the target', () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
    setPiece(board, 'e5', { type: 'pawn', color: 'white', hasMoved: true })
    setPiece(board, 'd5', { type: 'pawn', color: 'black', hasMoved: true })
    const state = baseGameState({ board, enPassantTarget: 'd6' })

    const after = play(state, 'e5', 'd6')
    const back = undoMoveInState(after, after.moveHistory[after.moveHistory.length - 1])
    expect(getPiece(back.board, 'd5')?.color).toBe('black')
    expect(getPiece(back.board, 'e5')?.color).toBe('white')
    expect(getPiece(back.board, 'd6')).toBeNull()
    expect(back.enPassantTarget).toBe('d6')
  })
})

describe('redoMoveInState', () => {
  test('re-applies the move and pops the redo stack', () => {
    const state = pawnBoard()
    const after = play(state, 'e2', 'e4')
    const back = undoMoveInState(after, after.moveHistory[after.moveHistory.length - 1])
    expect(back.redoHistory).toHaveLength(1)

    const redone = redoMoveInState(back, back.redoHistory[back.redoHistory.length - 1])
    expect(getPiece(redone.board, 'e4')?.color).toBe('white')
    expect(getPiece(redone.board, 'e2')).toBeNull()
    expect(redone.currentPlayer).toBe('black')
    expect(redone.enPassantTarget).toBe('e3')
    expect(redone.moveHistory).toHaveLength(1)
    expect(redone.redoHistory).toHaveLength(0)
    expect(keyOf(redone)).toBe(keyOf(after))
  })

  test('re-applies a promotion', () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(board, 'h6', { type: 'king', color: 'black', hasMoved: false })
    setPiece(board, 'a7', { type: 'pawn', color: 'white', hasMoved: true })
    const state = baseGameState({ board })

    const after = play(state, 'a7', 'a8', 'queen')
    const back = undoMoveInState(after, after.moveHistory[after.moveHistory.length - 1])
    expect(getPiece(back.board, 'a7')?.type).toBe('pawn')

    const redone = redoMoveInState(back, back.redoHistory[back.redoHistory.length - 1])
    expect(getPiece(redone.board, 'a8')?.type).toBe('queen')
    expect(keyOf(redone)).toBe(keyOf(after))
  })
})

describe('premove execution (applyMoveToState)', () => {
  const boardWith = (pieces: Array<[Square, { type: 'pawn' | 'rook' | 'king' | 'queen'; color: 'white' | 'black'; hasMoved: boolean }]>): GameState => {
    const board = createEmptyBoard()
    pieces.forEach(([sq, p]) => setPiece(board, sq, p))
    return baseGameState({ board })
  }

  test('izvede zakonit premove takoj po potezi AI in vrne vrsto AI', () => {
    const state = {
      ...boardWith([
        ['e1', { type: 'king', color: 'white', hasMoved: false }],
        ['e8', { type: 'king', color: 'black', hasMoved: false }],
        ['e2', { type: 'pawn', color: 'white', hasMoved: false }],
        ['e7', { type: 'pawn', color: 'black', hasMoved: false }],
      ]),
      currentPlayer: 'black' as const,
      premove: { from: 'e2' as Square, to: 'e4' as Square, pieceType: 'pawn' as const, color: 'white' as const },
    }

    const after = play(state, 'e7', 'e6')
    expect(getPiece(after.board, 'e4')?.color).toBe('white')
    expect(getPiece(after.board, 'e2')).toBeNull()
    expect(after.currentPlayer).toBe('black') // spet AI
    expect(after.moveHistory).toHaveLength(2)
    expect(after.premove).toBeNull()
    expect(after.premoveNotice).toBe('played')
  })

  test('tiho zavrže nezakonit premove', () => {
    const state = {
      ...boardWith([
        ['e1', { type: 'king', color: 'white', hasMoved: false }],
        ['e8', { type: 'king', color: 'black', hasMoved: false }],
        ['e2', { type: 'pawn', color: 'white', hasMoved: false }],
        ['a7', { type: 'pawn', color: 'black', hasMoved: false }],
      ]),
      currentPlayer: 'black' as const,
      premove: { from: 'e2' as Square, to: 'e5' as Square, pieceType: 'pawn' as const, color: 'white' as const },
    }

    const after = play(state, 'a7', 'a6')
    expect(getPiece(after.board, 'e2')?.type).toBe('pawn')
    expect(after.currentPlayer).toBe('white')
    expect(after.premove).toBeNull()
    expect(after.premoveNotice).toBe('discarded')
  })

  test('promovira premove kmeta v damo', () => {
    const state = {
      ...boardWith([
        ['e1', { type: 'king', color: 'white', hasMoved: false }],
        ['h6', { type: 'king', color: 'black', hasMoved: false }],
        ['a7', { type: 'pawn', color: 'white', hasMoved: true }],
        ['b7', { type: 'pawn', color: 'black', hasMoved: false }],
      ]),
      currentPlayer: 'black' as const,
      premove: { from: 'a7' as Square, to: 'a8' as Square, pieceType: 'pawn' as const, color: 'white' as const },
    }

    const after = play(state, 'b7', 'b6')
    expect(getPiece(after.board, 'a8')?.type).toBe('queen')
    expect(getPiece(after.board, 'a8')?.color).toBe('white')
    expect(after.moveHistory[1].notation).toBe('a8=Q')
  })

  test('zavrže premove, ko poteza AI konča igro', () => {
    const state = {
      ...boardWith([
        ['h1', { type: 'king', color: 'white', hasMoved: false }],
        ['g2', { type: 'pawn', color: 'white', hasMoved: true }],
        ['h2', { type: 'pawn', color: 'white', hasMoved: true }],
        ['a8', { type: 'king', color: 'black', hasMoved: false }],
        ['a2', { type: 'rook', color: 'black', hasMoved: true }],
      ]),
      currentPlayer: 'black' as const,
      premove: { from: 'g2' as Square, to: 'g3' as Square, pieceType: 'pawn' as const, color: 'white' as const },
    }

    const after = play(state, 'a2', 'a1') // Ra1# — mat belému
    expect(after.gameStatus).toBe('checkmate')
    expect(getPiece(after.board, 'g2')?.type).toBe('pawn')
    expect(after.premove).toBeNull()
    expect(after.premoveNotice).toBe('discarded')
    expect(after.moveHistory).toHaveLength(1)
  })

  test('brez premove ostane vedenje nespremenjeno', () => {
    const state = {
      ...boardWith([
        ['e1', { type: 'king', color: 'white', hasMoved: false }],
        ['e8', { type: 'king', color: 'black', hasMoved: false }],
        ['e2', { type: 'pawn', color: 'white', hasMoved: false }],
        ['e7', { type: 'pawn', color: 'black', hasMoved: false }],
      ]),
      currentPlayer: 'black' as const,
    }
    const after = play(state, 'e7', 'e6')
    expect(after.currentPlayer).toBe('white')
    expect(after.premove).toBeNull()
    expect(after.premoveNotice).toBeNull()
  })

  test('izvede premove ponovnega zajema, ko nasprotnik ujame figuro', () => {
    const state = {
      ...boardWith([
        ['e1', { type: 'king', color: 'white', hasMoved: false }],
        ['h8', { type: 'king', color: 'black', hasMoved: false }],
        ['d3', { type: 'pawn', color: 'white', hasMoved: true }], // recapture kandidat
        ['e4', { type: 'pawn', color: 'white', hasMoved: true }], // figura, ki jo AI ujame
        ['f5', { type: 'pawn', color: 'black', hasMoved: true }], // AI kmet, ki ujame e4
      ]),
      currentPlayer: 'black' as const,
      premove: { from: 'd3' as Square, to: 'e4' as Square, pieceType: 'pawn' as const, color: 'white' as const },
    }

    const after = play(state, 'f5', 'e4') // AI: f5xe4
    expect(getPiece(after.board, 'e4')?.color).toBe('white') // ponovni zajem uspel
    expect(getPiece(after.board, 'd3')).toBeNull()
    expect(after.moveHistory).toHaveLength(2)
    expect(after.premove).toBeNull()
    expect(after.premoveNotice).toBe('played')
  })

  test('board parity with applyEngineMove for normal moves, both castles, en passant, and all 4 promotions', () => {
    // 1. Normal move
    const normal = pawnBoard()
    const uiNormal = play(normal, 'e2', 'e4')
    const engNormal = applyEngineMove(normal.board, 'e2', 'e4', normal.castlingRights, normal.enPassantTarget, { applyPromotion: true })
    expect(uiNormal.board).toEqual(engNormal!.board)
    expect(uiNormal.castlingRights).toEqual(engNormal!.nextRights)
    expect(uiNormal.enPassantTarget).toEqual(engNormal!.nextEnPassant)

    // 2. King-side & queen-side castling
    const castleBoard = createEmptyBoard()
    setPiece(castleBoard, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(castleBoard, 'a1', { type: 'rook', color: 'white', hasMoved: false })
    setPiece(castleBoard, 'h1', { type: 'rook', color: 'white', hasMoved: false })
    setPiece(castleBoard, 'e8', { type: 'king', color: 'black', hasMoved: false })
    const castleState = baseGameState({ board: castleBoard })
    for (const to of ['g1', 'c1'] as const) {
      const uiCastle = play(castleState, 'e1', to)
      const engCastle = applyEngineMove(castleState.board, 'e1', to, castleState.castlingRights, null, { applyPromotion: true })
      expect(uiCastle.board).toEqual(engCastle!.board)
      expect(uiCastle.castlingRights).toEqual(engCastle!.nextRights)
    }

    // 3. En passant
    const epBoard = createEmptyBoard()
    setPiece(epBoard, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(epBoard, 'e8', { type: 'king', color: 'black', hasMoved: false })
    setPiece(epBoard, 'e5', { type: 'pawn', color: 'white', hasMoved: true })
    setPiece(epBoard, 'd5', { type: 'pawn', color: 'black', hasMoved: true })
    const epState = baseGameState({ board: epBoard, enPassantTarget: 'd6' })
    const uiEp = play(epState, 'e5', 'd6')
    const engEp = applyEngineMove(epState.board, 'e5', 'd6', epState.castlingRights, 'd6', { applyPromotion: true })
    expect(uiEp.board).toEqual(engEp!.board)

    // 4. All four human promotion choices
    const promoBoard = createEmptyBoard()
    setPiece(promoBoard, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(promoBoard, 'h6', { type: 'king', color: 'black', hasMoved: false })
    setPiece(promoBoard, 'a7', { type: 'pawn', color: 'white', hasMoved: true })
    const promoState = baseGameState({ board: promoBoard })
    for (const promo of ['queen', 'rook', 'bishop', 'knight'] as const) {
      const uiPromo = play(promoState, 'a7', 'a8', promo)
      const engPromo = applyEngineMove(promoState.board, 'a7', 'a8', promoState.castlingRights, null, {
        applyPromotion: true,
        promotionPiece: promo,
      })
      expect(uiPromo.board).toEqual(engPromo!.board)
      expect(getPiece(uiPromo.board, 'a8')?.type).toBe(promo)
    }
  })
})

describe('deterministic action timestamps (Task 22)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  test('reducing the same state and action twice produces identical state even when system time advances (click, drop, promotion, automatic premove, replay)', () => {
    vi.useFakeTimers()
    const fixedTime = new Date('2026-12-13T12:00:00.000Z')
    vi.setSystemTime(fixedTime)

    // 1. Click move (SELECT_SQUARE on valid target)
    const selectedClick = gameReducer(initialGameState, {
      type: 'SELECT_SQUARE',
      square: 'e2',
      timestamp: fixedTime,
    })
    const clickAction = {
      type: 'SELECT_SQUARE' as const,
      square: 'e4' as const,
      timestamp: new Date('2026-12-13T12:00:01.000Z'),
    }
    const clickFirst = gameReducer(selectedClick, clickAction)
    vi.advanceTimersByTime(5000)
    const clickSecond = gameReducer(selectedClick, clickAction)
    expect(clickSecond).toEqual(clickFirst)
    expect(clickFirst.moveHistory[0].timestamp).toEqual(clickAction.timestamp)

    // 2. Drop move (MAKE_MOVE)
    const dropAction = {
      type: 'MAKE_MOVE' as const,
      from: 'e2' as const,
      to: 'e4' as const,
      timestamp: new Date('2026-12-13T12:00:02.000Z'),
    }
    const dropFirst = gameReducer(selectedClick, dropAction)
    vi.advanceTimersByTime(5000)
    const dropSecond = gameReducer(selectedClick, dropAction)
    expect(dropSecond).toEqual(dropFirst)
    expect(dropFirst.moveHistory[0].timestamp).toEqual(dropAction.timestamp)

    // 3. Human promotion (COMPLETE_PROMOTION)
    const promoBoard = createEmptyBoard()
    setPiece(promoBoard, 'e1', { type: 'king', color: 'white', hasMoved: true })
    setPiece(promoBoard, 'h6', { type: 'king', color: 'black', hasMoved: true })
    setPiece(promoBoard, 'a7', { type: 'pawn', color: 'white', hasMoved: true })
    const promoPending: GameState = baseGameState({
      board: promoBoard,
      currentPlayer: 'white',
      pendingPromotion: { from: 'a7', to: 'a8', color: 'white' },
    })
    const promoAction = {
      type: 'COMPLETE_PROMOTION' as const,
      piece: 'rook' as const,
      timestamp: new Date('2026-12-13T12:00:03.000Z'),
    }
    const promoFirst = gameReducer(promoPending, promoAction)
    vi.advanceTimersByTime(5000)
    const promoSecond = gameReducer(promoPending, promoAction)
    expect(promoSecond).toEqual(promoFirst)
    expect(promoFirst.moveHistory[0].timestamp).toEqual(promoAction.timestamp)

    // 4. AI move with automatic premove (both moves share the triggering AI action's timestamp)
    const premoveBoard = createEmptyBoard()
    setPiece(premoveBoard, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(premoveBoard, 'e8', { type: 'king', color: 'black', hasMoved: false })
    setPiece(premoveBoard, 'e2', { type: 'pawn', color: 'white', hasMoved: false })
    setPiece(premoveBoard, 'e7', { type: 'pawn', color: 'black', hasMoved: false })
    const aiState: GameState = baseGameState({
      board: premoveBoard,
      currentPlayer: 'black',
      mode: 'pvai',
      aiSettings: { aiPlays: 'black', depth: 2, moveTimeMs: 500 },
      premove: { from: 'e2', to: 'e4', pieceType: 'pawn', color: 'white' },
    })
    const aiAction = {
      type: 'AI_MOVE' as const,
      revision: aiState.aiRevision,
      move: { from: 'e7' as const, to: 'e6' as const },
      timestamp: new Date('2026-12-13T12:00:04.000Z'),
    }
    const aiFirst = gameReducer(aiState, aiAction)
    vi.advanceTimersByTime(5000)
    const aiSecond = gameReducer(aiState, aiAction)
    expect(aiSecond).toEqual(aiFirst)
    expect(aiFirst.moveHistory).toHaveLength(2)
    expect(aiFirst.moveHistory[0].timestamp).toEqual(aiAction.timestamp)
    expect(aiFirst.moveHistory[1].timestamp).toEqual(aiAction.timestamp)

    // 5. Undo + Redo preserves original timestamps without sampling clock
    const undone = gameReducer(clickFirst, { type: 'UNDO_MOVE' })
    vi.advanceTimersByTime(10000)
    const redone = gameReducer(undone, { type: 'REDO_MOVE' })
    expect(redone.moveHistory[0].timestamp).toEqual(clickAction.timestamp)
  })
})
