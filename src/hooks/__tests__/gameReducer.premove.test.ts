import { describe, expect, it } from 'vitest'
import { gameReducer, initialGameState } from '../gameReducer'
import type { GameState, Move, Square } from '../../types/chess'
import { baseGameState, createEmptyBoard, setPiece, getPiece, position } from '../../test/chessTestUtils'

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
    const next = gameReducer(withPremove, {
      type: 'AI_MOVE',
      revision: withPremove.aiRevision,
      move: { from: 'e7', to: 'e5' },
    })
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

  it('partial selection cannot capture the AI dispatch and stale revisions are ignored after reset', () => {
    const play = (s: GameState, from: Square, to: Square) => {
      const sel = gameReducer(s, { type: 'SELECT_SQUARE', square: from })
      return gameReducer(sel, { type: 'MAKE_MOVE', from, to })
    }
    let state: GameState = { ...initialGameState, mode: 'pvp' }
    state = play(state, 'e2', 'e4')
    state = play(state, 'd7', 'd5')
    state = play(state, 'g1', 'f3')
    // Switch to Black AI mode; Black to move
    state = gameReducer(state, { type: 'TOGGLE_MODE' })
    const revAtBlackTurn = state.aiRevision

    // Human partially selects e4 while Black is thinking
    const withSelection = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e4' })
    expect(withSelection.selectedSquare).toBe('e4')

    // Deliver AI move d5-d4 atomically
    const next = gameReducer(withSelection, {
      type: 'AI_MOVE',
      revision: revAtBlackTurn,
      move: { from: 'd5', to: 'd4' },
    })

    expect(next.moveHistory[next.moveHistory.length - 1]?.notation).toBe('d4')
    expect(next.premove).toBeNull()
    expect(next.currentPlayer).toBe('white')

    // Reset, re-enter AI mode as White AI, and deliver the old revision again
    let resetState = gameReducer(next, { type: 'RESET_GAME' })
    resetState = gameReducer(resetState, { type: 'TOGGLE_MODE' })
    resetState = gameReducer(resetState, { type: 'SET_AI_SETTINGS', settings: { aiPlays: 'white' } })
    const staleIgnored = gameReducer(resetState, {
      type: 'AI_MOVE',
      revision: revAtBlackTurn,
      move: { from: 'e2', to: 'e4' },
    })
    expect(staleIgnored).toBe(resetState)
    expect(staleIgnored.moveHistory).toHaveLength(0)
  })

  it('AI promotion commits directly to queen without opening promotion dialog', () => {
    const pos = position(
      {
        c6: { type: 'king', color: 'white', hasMoved: true },
        b6: { type: 'queen', color: 'white', hasMoved: true },
        a8: { type: 'king', color: 'black', hasMoved: true },
        h2: { type: 'pawn', color: 'black', hasMoved: true },
      },
      'black'
    )
    const state: GameState = {
      ...pos,
      mode: 'pvai',
      aiSettings: { aiPlays: 'black', depth: 2, moveTimeMs: 1200, style: 'balanced' },
    }

    const next = gameReducer(state, {
      type: 'AI_MOVE',
      revision: state.aiRevision,
      move: { from: 'h2', to: 'h1' },
    })

    expect(getPiece(next.board, 'h1')?.type).toBe('queen')
    expect(getPiece(next.board, 'h1')?.color).toBe('black')
    expect(next.pendingPromotion).toBeNull()
    expect(next.moveHistory).toHaveLength(1)
  })

  it('rejects an illegal current AI_MOVE with error state and ignores stale responses', () => {
    const state = premoveState({ aiThinking: true })
    const illegal = gameReducer(state, {
      type: 'AI_MOVE',
      revision: state.aiRevision,
      move: { from: 'e7', to: 'e1' },
    })
    expect(illegal.aiError).toBe('AI could not finish this turn.')
    expect(illegal.aiThinking).toBe(false)
    expect(illegal.aiProgress).toBeNull()
    expect(illegal.moveHistory).toHaveLength(0)

    const stale = gameReducer(state, {
      type: 'AI_MOVE',
      revision: state.aiRevision + 99,
      move: { from: 'e7', to: 'e5' },
    })
    expect(stale).toBe(state)
  })
})
