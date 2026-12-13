import { expect, test } from 'vitest'
import { position } from '../../test/chessTestUtils'
import { getCoordinatesFromSquare } from '../../utils/board'
import { getValidMoves } from '../../utils/moveValidation'
import { countLoneKingEscapes } from '../evaluation'

test.each([
  ['rook', 'd5', 'g5', 'd3'],
  ['queen', 'd5', 'g5', 'd3'],
  ['queen', 'c5', 'g5', 'e3'],
  ['rook', 'b4', 'g5', 'e4'],
  ['queen', 'd5', 'd6', 'd3'],
] as const)('%s on %s with king on %s still attacks %s after the lone king leaves d4', (type, from, king, target) => {
  const { board, castlingRights } = position({
    [king]: { type: 'king', color: 'white', hasMoved: true },
    [from]: { type, color: 'white', hasMoved: true },
    d4: { type: 'king', color: 'black', hasMoved: true },
  }, 'black')
  const legal = getValidMoves(board, 'd4', 'black', castlingRights)
  expect(legal).not.toContain(target)
  const [r, c] = getCoordinatesFromSquare(from)
  const escapes = countLoneKingEscapes(
    getCoordinatesFromSquare('d4'), getCoordinatesFromSquare(king), { type, r, c }
  )
  expect(escapes).toBe(legal.length)
})
