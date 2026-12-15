import { describe, expect, it } from 'vitest'
import { evaluate } from '../../engine/evaluation'
import { MATE, scoreForMateIn } from '../../engine/mate'
import { createEmptyBoard, setPiece } from '../../test/chessTestUtils'
import {
  evalBarModel,
  evalBarWhitePercent,
  evalGraphDomain,
  evalPointsFromHistory,
  formatEvalTooltip,
  staticEvalWhiteCp,
} from '../evalDisplay'
import type { Move } from '../../types/chess'

const MATE_IN_3 = scoreForMateIn(3)

describe('eval bar (issue #8)', () => {
  it('maps an even score to 50:50', () => {
    expect(evalBarWhitePercent(0)).toBe(50)
  })

  it('maps one pawn for White to 60:40', () => {
    expect(evalBarWhitePercent(100)).toBe(60)
    expect(evalBarWhitePercent(-100)).toBe(40)
  })

  it('maps a search mate in 3 to 99:01', () => {
    expect(evalBarWhitePercent(MATE_IN_3)).toBe(99)
    expect(evalBarWhitePercent(-MATE_IN_3)).toBe(1)
  })

  it('clamps a large static score so it does not look like a finished game', () => {
    expect(evalBarWhitePercent(1000)).toBe(99)
    expect(evalBarWhitePercent(-1000)).toBe(1)
    expect(evalBarModel({ whiteCp: 90000, status: 'active', sideToMove: 'white' }).label).toBe('+900.00')
  })

  it('reads checkmate, stalemate, and draw from the game status', () => {
    const whiteMate = evalBarModel({ whiteCp: 12, status: 'checkmate', sideToMove: 'black' })
    expect(whiteMate.whitePercent).toBe(100)
    expect(whiteMate.label).toBe('White wins')
    expect(whiteMate.scoreCp).toBe(12)

    const blackMate = evalBarModel({ whiteCp: 12, status: 'checkmate', sideToMove: 'white' })
    expect(blackMate.whitePercent).toBe(0)
    expect(blackMate.label).toBe('Black wins')
    expect(blackMate.scoreCp).toBe(12)

    const stale = evalBarModel({ whiteCp: 100, status: 'stalemate', sideToMove: 'white' })
    expect(stale.whitePercent).toBe(50)
    expect(stale.label).toBe('Draw')
    expect(stale.scoreCp).toBe(100)

    const draw = evalBarModel({ whiteCp: -400, status: 'draw', sideToMove: 'black' })
    expect(draw.whitePercent).toBe(50)
    expect(draw.label).toBe('Draw')
    expect(draw.scoreCp).toBe(-400)
  })

  it('shows mate distance only for a search score', () => {
    const mate = evalBarModel({ whiteCp: MATE_IN_3, status: 'active', sideToMove: 'white' })
    expect(mate.label).toBe('+M3')
    expect(mate.whitePercent).toBe(99)

    const blackMate = evalBarModel({ whiteCp: -MATE_IN_3, status: 'check', sideToMove: 'black' })
    expect(blackMate.label).toBe('-M3')
    expect(blackMate.whitePercent).toBe(1)

    const pawns = evalBarModel({ whiteCp: 100, status: 'active', sideToMove: 'white' })
    expect(pawns.label).toBe('+1.00')
    expect(pawns.whitePercent).toBe(60)

    const even = evalBarModel({ whiteCp: 0, status: 'active', sideToMove: 'white' })
    expect(even.label).toBe('0.00')

    const depthOne = evalBarModel({ whiteCp: -MATE, status: 'active', sideToMove: 'white' })
    expect(depthOne.label).toBe('-M')
    expect(depthOne.whitePercent).toBe(1)
  })

  it('reports a White advantage as positive for either side to move', () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: true })
    setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: true })
    setPiece(board, 'd1', { type: 'queen', color: 'white', hasMoved: true })

    expect(staticEvalWhiteCp(board, 'white', 0)).toBe(evaluate(board, 'white', 0))
    expect(staticEvalWhiteCp(board, 'black', 0)).toBe(-evaluate(board, 'black', 0))
    expect(staticEvalWhiteCp(board, 'black', 0)).toBeGreaterThan(0)
  })
})

describe('eval graph (issue #8)', () => {
  it('describes a move with its number and the eval change', () => {
    expect(formatEvalTooltip({
      moveNumber: 12,
      notation: 'Nf6',
      prevEvalCp: 40,
      evalCp: -30,
    })).toBe('Move 12: Nf6 — eval +0.40 → -0.30 (change -0.70)')
  })

  it('keeps a quiet 40-move game on a -2 to +2 pawn axis', () => {
    const points = Array.from({ length: 40 }, (_, index) => ({
      evalCp: index % 2 === 0 ? 40 : -80,
    }))
    expect(evalGraphDomain(points)).toEqual({ min: -200, max: 200 })
    expect(evalGraphDomain([])).toEqual({ min: -200, max: 200 })
  })

  it('expands the axis when a score leaves -2 to +2', () => {
    expect(evalGraphDomain([{ evalCp: 250 }, { evalCp: -40 }])).toEqual({ min: -200, max: 250 })
    expect(evalGraphDomain([{ evalCp: -350 }])).toEqual({ min: -350, max: 200 })
  })

  it('builds one graph point per move that stored a score', () => {
    const history = [
      { notation: 'e4', evalCp: 20 },
      { notation: 'e5' },
      { notation: 'Nf3', evalCp: 15 },
    ] as Move[]

    expect(evalPointsFromHistory(history, 0)).toEqual([
      { moveNumber: 1, notation: 'e4', evalCp: 20, prevEvalCp: 0 },
      { moveNumber: 3, notation: 'Nf3', evalCp: 15, prevEvalCp: 20 },
    ])
  })
})
