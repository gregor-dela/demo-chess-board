import { describe, expect, it } from 'vitest'
import { gameReducer, initialGameState } from '../gameReducer'
import { getPieceAtSquare } from '../../utils/board'
import { QUIZ_POSITIONS } from '../../utils/coach'
import type { GameState, Square } from '../../types/chess'

const TS = new Date('2026-01-01T00:00:00Z')

function play(state: GameState, from: Square, to: Square): GameState {
  const selected = gameReducer(state, { type: 'SELECT_SQUARE', square: from, timestamp: TS })
  return gameReducer(selected, { type: 'MAKE_MOVE', from, to, timestamp: TS })
}

function puzzle(id: string): GameState {
  let state = gameReducer(initialGameState, { type: 'START_QUIZ' })
  const index = QUIZ_POSITIONS.findIndex((position) => position.id === id)
  for (let step = 0; step < index; step += 1) {
    state = gameReducer(state, { type: 'NEXT_QUIZ' })
  }
  return state
}

describe('winning-move quiz', () => {
  it('opens on the first position with the winning move hidden', () => {
    const state = gameReducer(initialGameState, { type: 'START_QUIZ' })
    const first = QUIZ_POSITIONS[0]

    expect(state.mode).toBe('pvp')
    expect(state.coach).toMatchObject({ index: 0, hintLevel: 0, grade: null })
    expect(state.currentPlayer).toBe('white')
    expect(state.orientation).toBe('whiteBottom')
    expect(state.moveHistory).toHaveLength(0)
    expect(state.gameStatus).toBe('active')
    expect(getPieceAtSquare(state.board, first.line[0].from)?.type).toBe('rook')
    expect(getPieceAtSquare(state.board, first.line[0].to)).toBeNull()
  })

  it('leaves a player-versus-AI match so the engine does not play the puzzle', () => {
    const state = gameReducer(
      { ...initialGameState, mode: 'pvai', aiThinking: true },
      { type: 'START_QUIZ' }
    )

    expect(state.mode).toBe('pvp')
    expect(state.aiThinking).toBe(false)
    expect(state.coach?.index).toBe(0)
  })

  it('calls the published first move good and ignores a second move', () => {
    const start = puzzle('rook-cutoff')
    const answered = play(start, 'a1', 'f1')

    expect(answered.coach?.grade).toBe('good')
    expect(getPieceAtSquare(answered.board, 'f1')?.type).toBe('rook')

    const second = play(answered, 'e8', 'd8')
    expect(getPieceAtSquare(second.board, 'e8')?.type).toBe('king')
    expect(second.coach?.grade).toBe('good')
    expect(second.moveHistory).toHaveLength(1)
  })

  it('calls a check that is not the winning move a mistake', () => {
    const answered = play(puzzle('rook-cutoff'), 'a1', 'a8')
    expect(answered.coach?.grade).toBe('mistake')
    expect(answered.gameStatus).toBe('check')
  })

  it('calls a move that does not give check a blunder', () => {
    const answered = play(puzzle('rook-cutoff'), 'd6', 'c5')
    expect(answered.coach?.grade).toBe('blunder')
    expect(answered.isInCheck).toBe(false)
  })

  it('clears the grade on undo and restores it on redo', () => {
    const answered = play(puzzle('rook-cutoff'), 'd6', 'c5')
    const undone = gameReducer(answered, { type: 'UNDO_MOVE' })

    expect(undone.coach?.grade).toBeNull()
    expect(getPieceAtSquare(undone.board, 'd6')?.type).toBe('king')
    expect(undone.moveHistory).toHaveLength(0)

    const redone = gameReducer(undone, { type: 'REDO_MOVE' })
    expect(redone.coach?.grade).toBe('blunder')
    expect(getPieceAtSquare(redone.board, 'c5')?.type).toBe('king')
  })

  it('reveals three hints and then stops', () => {
    let state = puzzle('back-rank-rook')
    state = gameReducer(state, { type: 'REVEAL_HINT' })
    state = gameReducer(state, { type: 'REVEAL_HINT' })
    state = gameReducer(state, { type: 'REVEAL_HINT' })
    const again = gameReducer(state, { type: 'REVEAL_HINT' })

    expect(state.coach?.hintLevel).toBe(3)
    expect(again.coach?.hintLevel).toBe(3)
  })

  it('reloads the same position on retry and moves to the next position', () => {
    const answered = play(puzzle('back-rank-rook'), 'a1', 'a8')
    const retried = gameReducer(answered, { type: 'RETRY_QUIZ' })

    expect(retried.coach).toMatchObject({ index: 0, hintLevel: 0, grade: null })
    expect(retried.moveHistory).toHaveLength(0)
    expect(getPieceAtSquare(retried.board, 'a1')?.type).toBe('rook')

    const next = gameReducer(retried, { type: 'NEXT_QUIZ' })
    expect(next.coach?.index).toBe(1)
    expect(getPieceAtSquare(next.board, 'd1')?.type).toBe('queen')
  })

  it('turns the board toward the side that has to find the move', () => {
    expect(puzzle('black-rooks').orientation).toBe('blackBottom')
    expect(puzzle('black-rooks').currentPlayer).toBe('black')
  })

  it('returns to a new game and keeps the board theme', () => {
    const themed = gameReducer(initialGameState, { type: 'SET_BOARD_THEME', theme: 'ocean' })
    const quiz = gameReducer(themed, { type: 'START_QUIZ' })
    const left = gameReducer(quiz, { type: 'RESET_GAME' })

    expect(left.coach).toBeNull()
    expect(left.mode).toBe('pvp')
    expect(left.boardTheme).toBe('ocean')
    expect(getPieceAtSquare(left.board, 'e2')?.type).toBe('pawn')
    expect(left.moveHistory).toHaveLength(0)
  })

  it('does not switch match mode while a quiz is open', () => {
    const quiz = puzzle('back-rank-rook')
    const toggled = gameReducer(quiz, { type: 'TOGGLE_MODE' })

    expect(toggled.mode).toBe('pvp')
    expect(toggled.coach?.index).toBe(0)
    expect(getPieceAtSquare(toggled.board, 'a1')?.type).toBe('rook')
  })

  it('ignores quiz actions during a normal match', () => {
    const hint = gameReducer(initialGameState, { type: 'REVEAL_HINT' })
    const next = gameReducer(initialGameState, { type: 'NEXT_QUIZ' })
    const retry = gameReducer(initialGameState, { type: 'RETRY_QUIZ' })

    expect(hint.coach).toBeNull()
    expect(next.coach).toBeNull()
    expect(retry.coach).toBeNull()
    expect(getPieceAtSquare(next.board, 'e2')?.type).toBe('pawn')
  })
})
