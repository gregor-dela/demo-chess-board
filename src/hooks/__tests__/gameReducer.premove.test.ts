import { describe, expect, it } from 'vitest'
import { gameReducer } from '../gameReducer'
import type { GameState, Move, Square } from '../../types/chess'
import { baseGameState, createEmptyBoard, setPiece, getPiece } from '../../test/chessTestUtils'

const premoveState = (overrides: Partial<GameState> = {}): GameState => {
  const board = createEmptyBoard()
  setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
  setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
  setPiece(board, 'e2', { type: 'pawn', color: 'white', hasMoved: false })
  setPiece(board, 'e7', { type: 'pawn', color: 'black', hasMoved: false })
  return baseGameState({
    board,
    mode: 'pvai',
    currentPlayer: 'black', // na potezi je AI (črni)
    aiSettings: { aiPlays: 'black' },
    ...overrides,
  })
}

const setPremove = (state: GameState): GameState => {
  const selected = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e2' })
  return gameReducer(selected, { type: 'MAKE_MOVE', from: 'e2', to: 'e4' })
}

const dummyMove = (from: Square, to: Square): Move => ({
  from,
  to,
  piece: { type: 'pawn', color: 'black', hasMoved: true },
  notation: `${to}`,
  timestamp: new Date(),
  prevHasMoved: false,
  prevCastlingRights: {
    white: { kingSide: true, queenSide: true },
    black: { kingSide: true, queenSide: true },
  },
})

describe('gameReducer - premove', () => {
  it('SELECT_SQUARE med potezo AI izbere človekovo figuro s psevdo-zakonitimi cilji', () => {
    const next = gameReducer(premoveState(), { type: 'SELECT_SQUARE', square: 'e2' })
    expect(next.selectedSquare).toBe('e2')
    expect(next.validMoves).toEqual(expect.arrayContaining(['e3', 'e4', 'd3', 'f3']))
  })

  it('MAKE_MOVE med potezo AI nastavi premove in počisti izbiro', () => {
    const next = setPremove(premoveState())
    expect(next.premove).toEqual({ from: 'e2', to: 'e4', pieceType: 'pawn', color: 'white' })
    expect(next.premoveNotice).toBe('set')
    expect(next.selectedSquare).toBeNull()
    expect(next.validMoves).toEqual([])
    // Poteza AI se ni izvedla, figura je še na e2.
    expect(getPiece(next.board, 'e2')?.type).toBe('pawn')
    expect(next.currentPlayer).toBe('black')
  })

  it('ponoven klik na izvorno polje premove ga prekliče', () => {
    const withPremove = setPremove(premoveState())
    const next = gameReducer(withPremove, { type: 'SELECT_SQUARE', square: 'e2' })
    expect(next.premove).toBeNull()
    expect(next.selectedSquare).toBeNull()
  })

  it('CLEAR_PREMOVE pobriše premove in zabeleži preklic', () => {
    const withPremove = setPremove(premoveState())
    const next = gameReducer(withPremove, { type: 'CLEAR_PREMOVE' })
    expect(next.premove).toBeNull()
    expect(next.premoveNotice).toBe('cancelled')
  })

  it('AI lahko med premove načinom normalno odigra svojo potezo', () => {
    const withPremove = setPremove(premoveState())
    const selected = gameReducer(withPremove, { type: 'SELECT_SQUARE', square: 'e7' })
    const next = gameReducer(selected, { type: 'MAKE_MOVE', from: 'e7', to: 'e5' })
    // AI-jeva poteza se izvede ...
    expect(getPiece(next.board, 'e5')?.type).toBe('pawn')
    expect(getPiece(next.board, 'e7')).toBeNull()
    // ... nato se samodejno izvede še zakonit premove, zato je spet na vrsti AI.
    expect(getPiece(next.board, 'e4')?.color).toBe('white')
    expect(next.premove).toBeNull()
    expect(next.currentPlayer).toBe('black')
  })

  it('TOGGLE_MODE in SET_AI_SETTINGS počistita premove', () => {
    const withPremove = setPremove(premoveState())
    const toggled = gameReducer(withPremove, { type: 'TOGGLE_MODE' })
    expect(toggled.premove).toBeNull()
    const settings = gameReducer(withPremove, { type: 'SET_AI_SETTINGS', settings: { depth: 4 } })
    expect(settings.premove).toBeNull()
  })

  it('UNDO_MOVE in REDO_MOVE počistita premove', () => {
    const move = dummyMove('e7', 'e5')
    const withPremove = setPremove(premoveState({ moveHistory: [move] }))
    expect(withPremove.premove).not.toBeNull()

    const undo = gameReducer(withPremove, { type: 'UNDO_MOVE' })
    expect(undo.premove).toBeNull()
    expect(undo.premoveNotice).toBeNull()

    const redo = gameReducer({ ...withPremove, redoHistory: [move] }, { type: 'REDO_MOVE' })
    expect(redo.premove).toBeNull()
  })

  it('v načinu pvp premove ni mogoč (izbira tuje figure ne nastavi premove)', () => {
    const state = premoveState({ mode: 'pvp' })
    const selected = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e2' })
    const next = gameReducer(selected, { type: 'MAKE_MOVE', from: 'e2', to: 'e4' })
    expect(next.premove).toBeNull()
  })
})
