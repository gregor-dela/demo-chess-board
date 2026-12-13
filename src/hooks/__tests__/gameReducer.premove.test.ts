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

const TS = new Date('2026-12-13T12:00:00.000Z')

const setPremove = (state: GameState): GameState => {
  const selected = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e2', timestamp: TS })
  return gameReducer(selected, { type: 'MAKE_MOVE', from: 'e2', to: 'e4', timestamp: TS })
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
    const next = gameReducer(premoveState(), { type: 'SELECT_SQUARE', square: 'e2', timestamp: TS })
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

  it('ponoven klik na izvorno polje premove ga prekliče in nastavi obvestilo cancelled', () => {
    const withPremove = setPremove(premoveState())
    const next = gameReducer(withPremove, { type: 'SELECT_SQUARE', square: 'e2', timestamp: TS })
    expect(next.premove).toBeNull()
    expect(next.premoveNotice).toBe('cancelled')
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
      timestamp: TS,
    })
    // AI-jeva poteza se izvede ...
    expect(getPiece(next.board, 'e5')?.type).toBe('pawn')
    expect(getPiece(next.board, 'e7')).toBeNull()
    // ... nato se samodejno izvede še zakonit premove, zato je spet na vrsti AI.
    expect(getPiece(next.board, 'e4')?.color).toBe('white')
    expect(next.premove).toBeNull()
    expect(next.currentPlayer).toBe('black')
    expect(next.premoveNotice).toBe('played')
    const reply = gameReducer(next, {
      type: 'AI_MOVE',
      revision: next.aiRevision,
      move: { from: 'e8', to: 'd8' },
      timestamp: TS,
    })
    expect(reply.moveHistory).toHaveLength(3)
    expect(reply.premoveNotice).toBeNull()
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
    const selected = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e2', timestamp: TS })
    const next = gameReducer(selected, { type: 'MAKE_MOVE', from: 'e2', to: 'e4', timestamp: TS })
    expect(next.premove).toBeNull()
  })

  it('partial selection cannot capture the AI dispatch and stale revisions are ignored after reset', () => {
    const play = (s: GameState, from: Square, to: Square) => {
      const sel = gameReducer(s, { type: 'SELECT_SQUARE', square: from, timestamp: TS })
      return gameReducer(sel, { type: 'MAKE_MOVE', from, to, timestamp: TS })
    }
    let state: GameState = { ...initialGameState, mode: 'pvp' }
    state = play(state, 'e2', 'e4')
    state = play(state, 'd7', 'd5')
    state = play(state, 'g1', 'f3')
    // Switch to Black AI mode; Black to move
    state = gameReducer(state, { type: 'TOGGLE_MODE' })
    const revAtBlackTurn = state.aiRevision

    // Human partially selects e4 while Black is thinking
    const withSelection = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e4', timestamp: TS })
    expect(withSelection.selectedSquare).toBe('e4')

    // Deliver AI move d5-d4 atomically
    const next = gameReducer(withSelection, {
      type: 'AI_MOVE',
      revision: revAtBlackTurn,
      move: { from: 'd5', to: 'd4' },
      timestamp: TS,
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
      timestamp: TS,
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
      timestamp: TS,
    })

    expect(getPiece(next.board, 'h1')?.type).toBe('queen')
    expect(getPiece(next.board, 'h1')?.color).toBe('black')
    expect(next.pendingPromotion).toBeNull()
    expect(next.moveHistory).toHaveLength(1)
  })

  it('only accepts human promotion requests and confirmations on the human turn', () => {
    const state = premoveState()
    setPiece(state.board, 'h2', { type: 'pawn', color: 'black', hasMoved: true })
    const promotion = { from: 'h2', to: 'h1', color: 'black' } as const
    const request = { type: 'REQUEST_PROMOTION', ...promotion } as const
    expect(gameReducer(state, request)).toBe(state)
    const confirmed = gameReducer({ ...state, pendingPromotion: promotion }, {
      type: 'COMPLETE_PROMOTION', piece: 'rook', timestamp: TS,
    })
    expect(confirmed.pendingPromotion).toBeNull()
    expect(confirmed.moveHistory).toHaveLength(0)
    expect(confirmed.board).toBe(state.board)

    const human = gameReducer(state, { type: 'TOGGLE_MODE' })
    expect(gameReducer(human, { ...request, from: 'e7' })).toBe(human)
    expect(gameReducer(human, request).pendingPromotion).toEqual(promotion)
  })

  it('rejects an invalid promotion piece from the worker without changing the board', () => {
    const state = premoveState()
    setPiece(state.board, 'h2', { type: 'pawn', color: 'black', hasMoved: true })
    const next = gameReducer(state, {
      type: 'AI_MOVE',
      revision: state.aiRevision,
      // @ts-expect-error Worker messages can violate the static PromotionPiece type.
      move: { from: 'h2', to: 'h1', promotion: 'king' },
      timestamp: TS,
    })
    expect(next.aiError).toBe('AI could not finish this turn.')
    expect(next.board).toBe(state.board)
    expect(next.moveHistory).toHaveLength(0)
  })

  it('rejects an illegal current AI_MOVE with error state and ignores stale responses', () => {
    const state = premoveState({ aiThinking: true })
    const illegal = gameReducer(state, {
      type: 'AI_MOVE',
      revision: state.aiRevision,
      move: { from: 'e7', to: 'e1' },
      timestamp: TS,
    })
    expect(illegal.aiError).toBe('AI could not finish this turn.')
    expect(illegal.aiThinking).toBe(false)
    expect(illegal.aiProgress).toBeNull()
    expect(illegal.moveHistory).toHaveLength(0)

    const stale = gameReducer(state, {
      type: 'AI_MOVE',
      revision: state.aiRevision + 99,
      move: { from: 'e7', to: 'e5' },
      timestamp: TS,
    })
    expect(stale).toBe(state)
  })

  it('rejects stale targets after mode toggle, AI side change, and mismatched drop source', () => {
    // In AI mode play e4, select d2 (premove targets include e3), toggle to PvP and click e3
    let state: GameState = {
      ...initialGameState,
      mode: 'pvai',
      aiSettings: { aiPlays: 'black', depth: 2, moveTimeMs: 1200, style: 'balanced' },
    }
    state = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e2', timestamp: TS })
    state = gameReducer(state, { type: 'MAKE_MOVE', from: 'e2', to: 'e4', timestamp: TS })
    expect(state.currentPlayer).toBe('black')

    const selectedD2 = gameReducer(state, { type: 'SELECT_SQUARE', square: 'd2', timestamp: TS })
    expect(selectedD2.validMoves).toContain('e3')

    const toggledPvp = gameReducer(selectedD2, { type: 'TOGGLE_MODE' })
    const afterClickE3 = gameReducer(toggledPvp, { type: 'SELECT_SQUARE', square: 'e3', timestamp: TS })
    expect(afterClickE3.moveHistory.map((m) => m.notation)).toEqual(['e4'])
    expect(getPiece(afterClickE3.board, 'd2')?.type).toBe('pawn')
    expect(getPiece(afterClickE3.board, 'e3')).toBeNull()

    // Repeat after changing AI side
    const changedSide = gameReducer(selectedD2, {
      type: 'SET_AI_SETTINGS',
      settings: { aiPlays: 'white' },
    })
    const afterSideClick = gameReducer(changedSide, { type: 'SELECT_SQUARE', square: 'e3', timestamp: TS })
    expect(afterSideClick.moveHistory.map((m) => m.notation)).toEqual(['e4'])
    expect(getPiece(afterSideClick.board, 'd2')?.type).toBe('pawn')

    // Select e2 then supply a1->e4 as drop data
    const selectedE2 = gameReducer(initialGameState, { type: 'SELECT_SQUARE', square: 'e2', timestamp: TS })
    const forgedDrop = gameReducer(selectedE2, { type: 'MAKE_MOVE', from: 'a1', to: 'e4', timestamp: TS })
    expect(forgedDrop).toBe(selectedE2)
  })

  it('human cannot move Black AI after e4 and DESELECT_SQUARE cancels premove with notice', () => {
    let state: GameState = {
      ...initialGameState,
      mode: 'pvai',
      aiSettings: { aiPlays: 'black', depth: 2, moveTimeMs: 1200, style: 'balanced' },
    }
    state = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e2', timestamp: TS })
    state = gameReducer(state, { type: 'MAKE_MOVE', from: 'e2', to: 'e4', timestamp: TS })

    const triedSelectBlack = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e7', timestamp: TS })
    expect(triedSelectBlack.selectedSquare).toBeNull()
    expect(triedSelectBlack.validMoves).toEqual([])

    const triedMoveBlack = gameReducer(triedSelectBlack, { type: 'MAKE_MOVE', from: 'e7', to: 'e5', timestamp: TS })
    expect(triedMoveBlack.moveHistory.map((m) => m.notation)).toEqual(['e4'])
    expect(getPiece(triedMoveBlack.board, 'e7')?.type).toBe('pawn')

    // Premove cancelled via DESELECT_SQUARE sets notice 'cancelled'
    const withPremove = setPremove(premoveState())
    const cancelled = gameReducer(withPremove, { type: 'DESELECT_SQUARE' })
    expect(cancelled.premove).toBeNull()
    expect(cancelled.premoveNotice).toBe('cancelled')
  })

  it('friendly-square premove recapture works on capture reply and discards on non-capture reply', () => {
    // White has pawn on e2 and knight on d3; Black has queen on d5 threatening d3
    const pos = position(
      {
        e1: { type: 'king', color: 'white', hasMoved: true },
        e8: { type: 'king', color: 'black', hasMoved: true },
        e2: { type: 'pawn', color: 'white', hasMoved: false },
        d3: { type: 'knight', color: 'white', hasMoved: true },
        d5: { type: 'queen', color: 'black', hasMoved: true },
      },
      'black'
    )
    const state: GameState = {
      ...pos,
      mode: 'pvai',
      aiSettings: { aiPlays: 'black', depth: 2, moveTimeMs: 1200, style: 'balanced' },
    }
    const sel = gameReducer(state, { type: 'SELECT_SQUARE', square: 'e2', timestamp: TS })
    expect(sel.validMoves).toContain('d3')
    const queued = gameReducer(sel, { type: 'SELECT_SQUARE', square: 'd3', timestamp: TS })
    expect(queued.premove).toEqual({ from: 'e2', to: 'd3', pieceType: 'pawn', color: 'white' })

    // Capture reply: Black plays Qxd3 -> White premove exd3 executes automatically
    const afterCapture = gameReducer(queued, {
      type: 'AI_MOVE',
      revision: queued.aiRevision,
      move: { from: 'd5', to: 'd3' },
      timestamp: TS,
    })
    expect(getPiece(afterCapture.board, 'd3')).toMatchObject({ type: 'pawn', color: 'white' })
    expect(afterCapture.premove).toBeNull()
    expect(afterCapture.premoveNotice).toBe('played')

    // Non-capture reply: Black plays Qe5 -> White premove e2->d3 is illegal (own knight still on d3) and discarded
    const afterQuiet = gameReducer(queued, {
      type: 'AI_MOVE',
      revision: queued.aiRevision,
      move: { from: 'd5', to: 'e5' },
      timestamp: TS,
    })
    expect(getPiece(afterQuiet.board, 'd3')).toMatchObject({ type: 'knight', color: 'white' })
    expect(getPiece(afterQuiet.board, 'e2')).toMatchObject({ type: 'pawn', color: 'white' })
    expect(afterQuiet.premove).toBeNull()
    expect(afterQuiet.premoveNotice).toBe('discarded')
  })

  it('redo ignores queued input', () => {
    const play = (s: GameState, from: Square, to: Square) => {
      const sel = gameReducer(s, { type: 'SELECT_SQUARE', square: from, timestamp: TS })
      return gameReducer(sel, { type: 'MAKE_MOVE', from, to, timestamp: TS })
    }
    let state: GameState = { ...initialGameState, mode: 'pvp' }
    state = play(state, 'e2', 'e4')
    state = play(state, 'e7', 'e5')
    state = play(state, 'g1', 'f3')
    state = play(state, 'b8', 'c6')

    // Undo three times -> only e4 remains
    state = gameReducer(state, { type: 'UNDO_MOVE' })
    state = gameReducer(state, { type: 'UNDO_MOVE' })
    state = gameReducer(state, { type: 'UNDO_MOVE' })
    expect(state.moveHistory.map((m) => m.notation)).toEqual(['e4'])

    // Switch to Black AI, queue premove d2->d4, then redo twice before AI replies
    state = gameReducer(state, { type: 'TOGGLE_MODE' })
    state = gameReducer(state, { type: 'SELECT_SQUARE', square: 'd2', timestamp: TS })
    state = gameReducer(state, { type: 'MAKE_MOVE', from: 'd2', to: 'd4', timestamp: TS })
    expect(state.premove).toMatchObject({ from: 'd2', to: 'd4' })

    state = gameReducer(state, { type: 'REDO_MOVE' })
    state = gameReducer(state, { type: 'REDO_MOVE' })

    expect(state.moveHistory.map((m) => m.notation)).toEqual(['e4', 'e5', 'Nf3'])
    expect(state.redoHistory.map((m) => m.notation)).toEqual(['Nc6'])
    expect(state.premove).toBeNull()
  })
})
