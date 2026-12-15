import { gameReducer, initialGameState } from '../gameReducer'
import { playLessonScript } from '../../tutorial/session'
import { getPiece } from '../../test/chessTestUtils'
import type { GameState, PromotionPiece, Square } from '../../types/chess'

const timestamp = new Date('2026-04-01T12:00:00Z')

function play(state: GameState, from: Square, to: Square, promotion?: PromotionPiece): GameState {
  const selected = gameReducer(state, { type: 'SELECT_SQUARE', square: from, timestamp })
  const moved = gameReducer(selected, { type: 'MAKE_MOVE', from, to, timestamp })
  if (!promotion) return moved
  return gameReducer(moved, { type: 'COMPLETE_PROMOTION', piece: promotion, timestamp })
}

function startLesson(lesson: number): GameState {
  return gameReducer(initialGameState, { type: 'SELECT_LESSON', lesson })
}

describe('interactive lessons', () => {
  it('stops when a scripted lesson move is not legal', () => {
    expect(() => playLessonScript(initialGameState, 'e2', 'e5')).toThrow(/not legal/)
  })

  it('does not advance when the learner moves a different pawn', () => {
    const started = gameReducer(initialGameState, { type: 'START_TUTORIAL' })

    const wrong = play(started, 'd2', 'd4')

    expect(wrong.tutorialLesson).toBe(0)
    expect(wrong.tutorialTaskIndex).toBe(0)
    expect(wrong.moveHistory).toHaveLength(0)
    expect(getPiece(wrong.board, 'e2')).toMatchObject({ type: 'pawn', color: 'white' })
    expect(getPiece(wrong.board, 'd2')).toMatchObject({ type: 'pawn', color: 'white' })
    expect(wrong.tutorialFeedback).toBe('incorrect')
  })

  it('plays the pawn lesson: e4, d5, capture, then promotion', () => {
    let state = gameReducer(initialGameState, { type: 'START_TUTORIAL' })
    expect(state.mode).toBe('tutorial')

    state = play(state, 'e2', 'e4')
    expect(state.tutorialTaskIndex).toBe(1)
    expect(state.moveHistory.map((move) => move.notation)).toEqual(['e4'])

    state = play(state, 'd7', 'd5')
    expect(state.tutorialTaskIndex).toBe(2)

    const missed = play(state, 'e4', 'e5')
    expect(missed.tutorialTaskIndex).toBe(2)
    expect(getPiece(missed.board, 'd5')).toMatchObject({ type: 'pawn', color: 'black' })

    state = play(state, 'e4', 'd5')
    expect(state.moveHistory.at(-1)?.notation).toBe('exd5')
    expect(state.tutorialHold).toBe(true)
    expect(getPiece(state.board, 'd5')).toMatchObject({ type: 'pawn', color: 'white' })

    state = gameReducer(state, { type: 'CONTINUE_LESSON' })
    expect(state.tutorialTaskIndex).toBe(3)
    expect(getPiece(state.board, 'e7')).toMatchObject({ type: 'pawn', color: 'white' })

    const rook = play(state, 'e7', 'e8', 'rook')
    expect(rook.tutorialTaskIndex).toBe(3)
    expect(getPiece(rook.board, 'e7')).toMatchObject({ type: 'pawn', color: 'white' })
    expect(rook.tutorialFeedback).toBe('incorrect')

    state = play(state, 'e7', 'e8', 'queen')
    expect(getPiece(state.board, 'e8')).toMatchObject({ type: 'queen', color: 'white' })
    expect(state.tutorialTaskIndex).toBe(4)
    expect(state.tutorialFeedback).toBeNull()
  })

  it('repeats the pawn lesson and then continues to the rook', () => {
    let state = gameReducer(initialGameState, { type: 'START_TUTORIAL' })
    state = play(state, 'e2', 'e4')
    state = play(state, 'd7', 'd5')
    state = play(state, 'e4', 'd5')
    state = gameReducer(state, { type: 'CONTINUE_LESSON' })
    state = play(state, 'e7', 'e8', 'queen')

    const repeated = gameReducer(state, { type: 'REPEAT_LESSON' })
    expect(repeated.tutorialLesson).toBe(0)
    expect(repeated.tutorialTaskIndex).toBe(0)
    expect(getPiece(repeated.board, 'e2')).toMatchObject({ type: 'pawn', color: 'white' })

    const next = gameReducer(state, { type: 'CONTINUE_LESSON' })
    expect(next.tutorialLesson).toBe(1)
    expect(next.tutorialTaskIndex).toBe(0)
    const moved = play(next, 'a1', 'a4')
    expect(moved.tutorialTaskIndex).toBe(1)
    expect(getPiece(moved.board, 'a4')).toMatchObject({ type: 'rook', color: 'white' })
  })

  it('teaches the rook, knight, bishop, queen, and king', () => {
    const rook = play(play(play(startLesson(1), 'a1', 'a4'), 'a4', 'd4'), 'd4', 'd7')
    expect(rook.tutorialTaskIndex).toBe(3)
    expect(getPiece(startLesson(1).board, 'd7')).toMatchObject({ type: 'pawn', color: 'black' })
    expect(getPiece(rook.board, 'd7')).toMatchObject({ type: 'rook', color: 'white' })

    const knight = play(play(play(startLesson(2), 'g1', 'f3'), 'f3', 'h4'), 'h4', 'f5')
    expect(knight.tutorialTaskIndex).toBe(3)
    expect(getPiece(knight.board, 'f5')).toMatchObject({ type: 'knight', color: 'white' })

    const bishop = play(play(startLesson(3), 'f1', 'c4'), 'c4', 'a2')
    expect(bishop.tutorialTaskIndex).toBe(2)
    expect(getPiece(bishop.board, 'a2')).toMatchObject({ type: 'bishop', color: 'white' })

    const queen = play(play(startLesson(4), 'd1', 'd4'), 'd4', 'a7')
    expect(queen.tutorialTaskIndex).toBe(2)
    expect(getPiece(queen.board, 'a7')).toMatchObject({ type: 'queen', color: 'white' })

    const king = play(play(play(startLesson(5), 'e1', 'e2'), 'e2', 'f3'), 'f3', 'f2')
    expect(king.tutorialTaskIndex).toBe(3)
    expect(getPiece(king.board, 'f2')).toMatchObject({ type: 'king', color: 'white' })
  })

  it('plays en passant, both castles, and a promotion in the special-moves lesson', () => {
    let state = startLesson(6)
    state = play(state, 'd7', 'd5')
    state = play(state, 'e5', 'd6')
    expect(state.moveHistory.at(-1)?.notation).toContain('e.p.')
    expect(getPiece(state.board, 'd6')).toMatchObject({ type: 'pawn', color: 'white' })
    expect(getPiece(state.board, 'd5')).toBeNull()

    state = gameReducer(state, { type: 'CONTINUE_LESSON' })
    state = play(state, 'e1', 'g1')
    expect(state.moveHistory.at(-1)?.notation).toBe('O-O')
    expect(getPiece(state.board, 'g1')).toMatchObject({ type: 'king', color: 'white' })
    expect(getPiece(state.board, 'f1')).toMatchObject({ type: 'rook', color: 'white' })

    state = gameReducer(state, { type: 'CONTINUE_LESSON' })
    state = play(state, 'e1', 'c1')
    expect(state.moveHistory.at(-1)?.notation).toBe('O-O-O')
    expect(getPiece(state.board, 'c1')).toMatchObject({ type: 'king', color: 'white' })
    expect(getPiece(state.board, 'd1')).toMatchObject({ type: 'rook', color: 'white' })

    state = gameReducer(state, { type: 'CONTINUE_LESSON' })
    state = play(state, 'e7', 'e8', 'queen')
    expect(getPiece(state.board, 'e8')).toMatchObject({ type: 'queen', color: 'white' })
    expect(state.tutorialTaskIndex).toBe(5)
  })

  it('shows check, holds a stalemate, then mates with Scholar\'s mate', () => {
    let state = startLesson(7)
    state = play(state, 'a1', 'a8')
    expect(state.gameStatus).toBe('check')
    expect(state.tutorialTaskIndex).toBe(1)

    state = play(state, 'e8', 'e7')
    expect(state.gameStatus).toBe('active')
    state = gameReducer(state, { type: 'CONTINUE_LESSON' })

    state = play(state, 'b6', 'c7')
    expect(state.gameStatus).toBe('stalemate')
    expect(state.tutorialHold).toBe(true)
    expect(getPiece(state.board, 'c7')).toMatchObject({ type: 'queen', color: 'white' })

    state = gameReducer(state, { type: 'CONTINUE_LESSON' })
    expect(state.tutorialHold).toBe(false)
    expect(getPiece(state.board, 'e2')).toMatchObject({ type: 'pawn', color: 'white' })

    state = play(state, 'e2', 'e4')
    state = play(state, 'd1', 'h5')
    state = play(state, 'f1', 'c4')
    state = play(state, 'h5', 'f7')

    expect(state.gameStatus).toBe('checkmate')
    expect(state.currentPlayer).toBe('black')
    expect(state.moveHistory.at(-1)?.notation).toBe('Qxf7#')
    expect(state.tutorialTaskIndex).toBe(7)
  })

  it('draws by the 50-move clock from the FEN, threefold counts, and insufficient material', () => {
    let state = startLesson(8)
    expect(state.halfMoveClock).toBe(99)

    state = play(state, 'h1', 'h4')
    expect(state.halfMoveClock).toBeGreaterThanOrEqual(100)
    expect(state.gameStatus).toBe('draw')
    expect(state.tutorialHold).toBe(true)

    state = gameReducer(state, { type: 'CONTINUE_LESSON' })
    state = play(state, 'a1', 'a2')
    expect(state.gameStatus).toBe('draw')
    expect(Math.max(...Object.values(state.positionCounts))).toBeGreaterThanOrEqual(3)

    state = gameReducer(state, { type: 'CONTINUE_LESSON' })
    state = play(state, 'e1', 'd2')
    expect(state.gameStatus).toBe('draw')
    expect(getPiece(state.board, 'd2')).toMatchObject({ type: 'king', color: 'white' })

    state = gameReducer(state, { type: 'CONTINUE_LESSON' })
    state = play(state, 'c1', 'a3')
    expect(state.gameStatus).toBe('draw')
    expect(getPiece(state.board, 'a3')).toMatchObject({ type: 'bishop', color: 'white' })
    expect(state.tutorialTaskIndex).toBe(4)

    const finished = gameReducer(state, { type: 'CONTINUE_LESSON' })
    expect(finished.tutorialLesson).toBe(9)
  })

  it('ignores undo and mode toggle during a lesson, and exit returns to a new game', () => {
    const started = gameReducer(initialGameState, { type: 'START_TUTORIAL' })
    const moved = play(started, 'e2', 'e4')

    const undone = gameReducer(moved, { type: 'UNDO_MOVE' })
    expect(undone.moveHistory).toHaveLength(moved.moveHistory.length)
    expect(undone.tutorialTaskIndex).toBe(moved.tutorialTaskIndex)

    const toggled = gameReducer(moved, { type: 'TOGGLE_MODE' })
    expect(toggled.mode).toBe('tutorial')

    const midGame = play(initialGameState, 'e2', 'e4')
    const ignored = gameReducer(midGame, { type: 'EXIT_TUTORIAL' })
    expect(ignored.mode).toBe('pvp')
    expect(ignored.moveHistory).toHaveLength(1)
    expect(ignored.moveHistory[0].notation).toBe('e4')

    const exited = gameReducer(moved, { type: 'EXIT_TUTORIAL' })
    expect(exited.mode).toBe('pvp')
    expect(exited.tutorialLesson).toBe(0)
    expect(getPiece(exited.board, 'e2')).toMatchObject({ type: 'pawn', color: 'white' })
    expect(exited.moveHistory).toHaveLength(0)
  })
})
