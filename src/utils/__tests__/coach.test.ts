import { describe, expect, it } from 'vitest'
import { applyEngineMove, buildMoveRecord } from '../chessUtils'
import { computeGameStatus, isKingInCheck } from '../moveValidation'
import { getPieceAtSquare } from '../board'
import { generateAlgebraicNotation } from '../notation'
import { parseFen } from '../../test/chessTestUtils'
import type { Board, PieceColor, Square } from '../../types/chess'
import {
  QUIZ_POSITIONS,
  gradeAnswer,
  gradeQuiz,
  hintForMove,
  loadQuiz,
  solutionHints,
  type QuizPosition,
} from '../coach'

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const

function sideOf(square: Square): 'queenside' | 'kingside' {
  return square[0] <= 'd' ? 'queenside' : 'kingside'
}

function samePieces(actual: Board, expected: Board) {
  for (let rank = 0; rank < 8; rank += 1) {
    for (let file = 0; file < 8; file += 1) {
      expect(actual[rank][file]?.type ?? null).toBe(expected[rank][file]?.type ?? null)
      expect(actual[rank][file]?.color ?? null).toBe(expected[rank][file]?.color ?? null)
    }
  }
}

function sanOf(puzzle: QuizPosition): string {
  const position = parseFen(puzzle.fen)
  const step = puzzle.line[0]
  const piece = getPieceAtSquare(position.board, step.from)
  if (!piece) throw new Error(`missing piece on ${step.from}`)
  const captured = getPieceAtSquare(position.board, step.to)
  const applied = applyEngineMove(position.board, step.from, step.to, position.rights, position.enPassant, {
    applyPromotion: true,
  })
  if (!applied) throw new Error(`could not play ${step.from}${step.to}`)
  const nextTurn: PieceColor = position.turn === 'white' ? 'black' : 'white'
  const status = computeGameStatus(applied.board, nextTurn, applied.nextRights, applied.nextEnPassant)
  const record = buildMoveRecord({
    from: step.from,
    to: step.to,
    piece,
    captured,
    prevHasMoved: piece.hasMoved,
    prevCastlingRights: position.rights,
    prevEnPassantTarget: position.enPassant,
  })
  const notationStatus = status === 'checkmate' || status === 'check' ? status : 'active'
  return generateAlgebraicNotation(position.board, record, notationStatus)
}

function playLine(puzzle: QuizPosition) {
  let position = parseFen(puzzle.fen)
  const opponent: PieceColor = position.turn === 'white' ? 'black' : 'white'
  expect(isKingInCheck(position.board, opponent)).toBe(false)
  const notes: string[] = []
  puzzle.line.forEach((step, index) => {
    const applied = applyEngineMove(position.board, step.from, step.to, position.rights, position.enPassant, {
      applyPromotion: true,
    })
    expect(applied, `${puzzle.id} move ${index + 1}`).not.toBeNull()
    if (!applied) return
    const turn: PieceColor = position.turn === 'white' ? 'black' : 'white'
    const status = computeGameStatus(applied.board, turn, applied.nextRights, applied.nextEnPassant)
    notes.push(status)
    position = {
      board: applied.board,
      turn,
      rights: applied.nextRights,
      enPassant: applied.nextEnPassant,
    }
  })
  return notes
}

describe('winning-move coach', () => {
  it('publishes ten positions that include mate in one, two, and three', () => {
    expect(QUIZ_POSITIONS).toHaveLength(10)
    expect(new Set(QUIZ_POSITIONS.map((puzzle) => puzzle.mateIn))).toEqual(new Set([1, 2, 3]))
  })

  it('mates on the last move of each line and not before', () => {
    expect(QUIZ_POSITIONS).toHaveLength(10)
    for (const puzzle of QUIZ_POSITIONS) {
      const statuses = playLine(puzzle)
      expect(statuses, puzzle.id).toHaveLength(puzzle.mateIn * 2 - 1)
      expect(statuses.slice(0, -1).every((status) => status !== 'checkmate')).toBe(true)
      expect(statuses[statuses.length - 1]).toBe('checkmate')
    }
  })

  it('loads the same pieces and side to move as the position diagram', () => {
    expect(QUIZ_POSITIONS).toHaveLength(10)
    for (const puzzle of QUIZ_POSITIONS) {
      const diagram = parseFen(puzzle.fen)
      const loaded = loadQuiz(puzzle)
      expect(loaded.turn).toBe(diagram.turn)
      samePieces(loaded.board, diagram.board)
    }
  })

  it('names the destination side, then the piece, then the algebraic move', () => {
    expect(hintForMove({ color: 'white', piece: 'queen', to: 'd8', san: 'Qd8#' }, 1)).toBe(
      'Move a white piece to the queenside.'
    )
    expect(hintForMove({ color: 'black', piece: 'knight', to: 'f6', san: 'Nf6' }, 1)).toBe(
      'Move a black piece to the kingside.'
    )
    expect(hintForMove({ color: 'white', piece: 'rook', to: 'a8', san: 'Ra8#' }, 2)).toBe('Move the rook.')
    expect(hintForMove({ color: 'white', piece: 'queen', to: 'h5', san: 'Qh5+' }, 3)).toBe('The move is Qh5+.')

    for (const file of FILES) {
      const to = `${file}4` as Square
      expect(hintForMove({ color: 'white', piece: 'bishop', to, san: `B${to}` }, 1)).toBe(
        `Move a white piece to the ${sideOf(to)}.`
      )
    }
  })

  it('keeps the move hidden until the third hint and then shows the algebraic notation', () => {
    expect(QUIZ_POSITIONS).toHaveLength(10)
    for (const puzzle of QUIZ_POSITIONS) {
      const [side, piece, move] = solutionHints(puzzle)
      const step = puzzle.line[0]
      expect(side).toBe(`Move a ${parseFen(puzzle.fen).turn} piece to the ${sideOf(step.to)}.`)
      expect(side).not.toContain(step.to)
      expect(piece).not.toContain(step.to)
      expect(move).toBe(`The move is ${sanOf(puzzle)}.`)
    }
  })

  it('marks a solution or a mate as good, a check as a mistake, and any other move as a blunder', () => {
    expect(gradeAnswer({ matchesSolution: true, isCheckmate: false, givesCheck: false })).toBe('good')
    expect(gradeAnswer({ matchesSolution: false, isCheckmate: true, givesCheck: true })).toBe('good')
    expect(gradeAnswer({ matchesSolution: false, isCheckmate: false, givesCheck: true })).toBe('mistake')
    expect(gradeAnswer({ matchesSolution: false, isCheckmate: false, givesCheck: false })).toBe('blunder')
  })

  it('grades the latest move and clears the grade when the attempt has no move', () => {
    const index = QUIZ_POSITIONS.findIndex((puzzle) => puzzle.id === 'rook-cutoff')
    const quiet = { gameStatus: 'active' as const, isInCheck: false }

    expect(gradeQuiz(index, [], quiet)).toBeNull()
    expect(gradeQuiz(index, [{ from: 'a1', to: 'f1' }], quiet)).toBe('good')
    expect(gradeQuiz(index, [{ from: 'a1', to: 'a8' }], { gameStatus: 'check', isInCheck: true })).toBe('mistake')
    expect(gradeQuiz(index, [{ from: 'd6', to: 'c5' }], quiet)).toBe('blunder')
  })

  it('explains each position in one sentence of at most 100 characters', () => {
    expect(QUIZ_POSITIONS).toHaveLength(10)
    const explanations = QUIZ_POSITIONS.map((puzzle) => puzzle.explanation)
    expect(new Set(explanations).size).toBe(QUIZ_POSITIONS.length)
    for (const text of explanations) {
      expect(text.length).toBeGreaterThan(0)
      expect(text.length).toBeLessThanOrEqual(100)
      expect(text.endsWith('.')).toBe(true)
      expect(text.slice(0, -1)).not.toMatch(/[.!?]/)
    }
  })
})
