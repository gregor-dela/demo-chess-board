import { evaluate, kingDanger, kingSafety } from '../evaluation'
import { createEmptyBoard, position } from '../../test/chessTestUtils'

test('doubled pawns penalize white', () => {
  const b = createEmptyBoard()
  b[7][4] = { type: 'king', color: 'white', hasMoved: false }
  b[0][4] = { type: 'king', color: 'black', hasMoved: false }
  b[6][2] = { type: 'pawn', color: 'white', hasMoved: false }
  b[5][2] = { type: 'pawn', color: 'white', hasMoved: false }
  const s = evaluate(b, 'white', 0)
  // baseline with same material but without doubled structure
  b[5][2] = null
  b[5][3] = { type: 'pawn', color: 'white', hasMoved: false }
  const s2 = evaluate(b, 'white', 0)
  expect(s).toBeLessThan(s2)
})

test('passed pawn bonus increases eval', () => {
  const b = createEmptyBoard()
  b[7][4] = { type: 'king', color: 'white', hasMoved: false }
  b[0][4] = { type: 'king', color: 'black', hasMoved: false }
  b[6][4] = { type: 'pawn', color: 'white', hasMoved: false }
  const s = evaluate(b, 'white', 0)
  b[1][3] = { type: 'pawn', color: 'black', hasMoved: false } // add blocking pawn diagonally ahead
  const s2 = evaluate(b, 'white', 0)
  expect(s).toBeGreaterThanOrEqual(s2)
})

test('rook on open file has bonus', () => {
  const b = createEmptyBoard()
  b[7][4] = { type: 'king', color: 'white', hasMoved: false }
  b[0][4] = { type: 'king', color: 'black', hasMoved: false }
  b[7][0] = { type: 'rook', color: 'white', hasMoved: false }
  b[6][1] = { type: 'pawn', color: 'white', hasMoved: false } // same material, rook file remains open
  const s = evaluate(b, 'white', 0)
  b[6][1] = null
  b[6][0] = { type: 'pawn', color: 'white', hasMoved: false } // same material, rook file becomes closed
  const s2 = evaluate(b, 'white', 0)
  expect(s).toBeGreaterThan(s2)
})

test('bishop pair bonus applies', () => {
  const b = createEmptyBoard()
  b[7][4] = { type: 'king', color: 'white', hasMoved: false }
  b[0][4] = { type: 'king', color: 'black', hasMoved: false }
  b[7][2] = { type: 'bishop', color: 'white', hasMoved: false }
  b[7][5] = { type: 'bishop', color: 'white', hasMoved: false }
  const s = evaluate(b, 'white', 0)
  b[7][5] = null
  const s2 = evaluate(b, 'white', 0)
  expect(s).toBeGreaterThan(s2)
})

test('white king safety looks toward rank two', () => {
  // White Kg1 with friendly shield on f2/g2/h2 vs empty shield (isolated from PST)
  const whiteShield = position({
    g1: { type: 'king', color: 'white', hasMoved: true },
    a8: { type: 'king', color: 'black', hasMoved: true },
    f2: { type: 'pawn', color: 'white', hasMoved: false },
    g2: { type: 'pawn', color: 'white', hasMoved: false },
    h2: { type: 'pawn', color: 'white', hasMoved: false },
  }).board
  const whiteEmpty = position({
    g1: { type: 'king', color: 'white', hasMoved: true },
    a8: { type: 'king', color: 'black', hasMoved: true },
  }).board
  expect(kingSafety(whiteShield)).toBeGreaterThan(kingSafety(whiteEmpty))
  expect(kingSafety(whiteShield) - kingSafety(whiteEmpty)).toBe(30)

  // Enemy black pawns on f2 or h2 attack White Kg1 (isolated from PST)
  const whiteAttackedF2 = position({
    g1: { type: 'king', color: 'white', hasMoved: true },
    a8: { type: 'king', color: 'black', hasMoved: true },
    f2: { type: 'pawn', color: 'black', hasMoved: true },
  }).board
  const whiteAttackedH2 = position({
    g1: { type: 'king', color: 'white', hasMoved: true },
    a8: { type: 'king', color: 'black', hasMoved: true },
    h2: { type: 'pawn', color: 'black', hasMoved: true },
  }).board
  const whiteNeutralD2 = position({
    g1: { type: 'king', color: 'white', hasMoved: true },
    a8: { type: 'king', color: 'black', hasMoved: true },
    d2: { type: 'pawn', color: 'black', hasMoved: true },
  }).board
  expect(kingDanger(whiteAttackedF2)).toBeLessThan(kingDanger(whiteNeutralD2))
  expect(kingDanger(whiteAttackedH2)).toBeLessThan(kingDanger(whiteNeutralD2))
  // Full evaluate() also reflects the pawn threat with identical rank-2 PST/structure
  expect(evaluate(whiteAttackedF2, 'white', 0)).toBeLessThan(evaluate(whiteNeutralD2, 'white', 0))
  expect(evaluate(whiteAttackedH2, 'white', 0)).toBeLessThan(evaluate(whiteNeutralD2, 'white', 0))

  // Mirrored colors and ranks: Black Kg8 with friendly shield on f7/g7/h7 vs empty shield
  const blackShield = position({
    g8: { type: 'king', color: 'black', hasMoved: true },
    a1: { type: 'king', color: 'white', hasMoved: true },
    f7: { type: 'pawn', color: 'black', hasMoved: false },
    g7: { type: 'pawn', color: 'black', hasMoved: false },
    h7: { type: 'pawn', color: 'black', hasMoved: false },
  }).board
  const blackEmpty = position({
    g8: { type: 'king', color: 'black', hasMoved: true },
    a1: { type: 'king', color: 'white', hasMoved: true },
  }).board
  expect(kingSafety(blackShield)).toBeLessThan(kingSafety(blackEmpty))
  expect(kingSafety(blackEmpty) - kingSafety(blackShield)).toBe(30)

  // Enemy white pawns on f7 or h7 attack Black Kg8
  const blackAttackedF7 = position({
    g8: { type: 'king', color: 'black', hasMoved: true },
    a1: { type: 'king', color: 'white', hasMoved: true },
    f7: { type: 'pawn', color: 'white', hasMoved: true },
  }).board
  const blackAttackedH7 = position({
    g8: { type: 'king', color: 'black', hasMoved: true },
    a1: { type: 'king', color: 'white', hasMoved: true },
    h7: { type: 'pawn', color: 'white', hasMoved: true },
  }).board
  const blackNeutralD7 = position({
    g8: { type: 'king', color: 'black', hasMoved: true },
    a1: { type: 'king', color: 'white', hasMoved: true },
    d7: { type: 'pawn', color: 'white', hasMoved: true },
  }).board
  expect(kingDanger(blackAttackedF7)).toBeGreaterThan(kingDanger(blackNeutralD7))
  expect(kingDanger(blackAttackedH7)).toBeGreaterThan(kingDanger(blackNeutralD7))
  expect(evaluate(blackAttackedF7, 'black', 0)).toBeLessThan(evaluate(blackNeutralD7, 'black', 0))
  expect(evaluate(blackAttackedH7, 'black', 0)).toBeLessThan(evaluate(blackNeutralD7, 'black', 0))
})
