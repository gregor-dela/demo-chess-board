import { expect, test } from 'vitest'
import { getPiece, NO_CASTLING_RIGHTS, parseFen, position } from '../../test/chessTestUtils'
import { generatePositionKey } from '../../utils/chessUtils'
import { findKingPosition, getValidMoves, isKingInCheck } from '../../utils/moveValidation'
import { advance, defend, EASY_MEDIUM, endgames, fen, MEDIUM, play, playIterative, RESISTANCE, result, SETTINGS } from './endgames'
import { proveWins } from './endgameProof'

let rookProof: ReturnType<typeof proveWins> | undefined
const rookDistance = () => rookProof ??= proveWins('rook')

for (const piece of ['queen', 'rook'] as const) {
  test(`starts 100 distinct, legal ${piece} wins with the stronger side to move`, () => {
    const games = endgames(piece)
    expect(games).toHaveLength(100)
    expect(games.filter(g => g.currentPlayer === 'white')).toHaveLength(50)
    expect(new Set(games.map(g => fen(g).split(' ')[0].toLowerCase())).size).toBe(100)
    expect(games.map(fen)).toEqual(endgames(piece).map(fen))
    for (const game of games) {
      const { board, currentPlayer, castlingRights, positionCounts } = game
      const defender = currentPlayer === 'white' ? 'black' : 'white'
      const pieces = board.flat().filter(Boolean)
      expect(pieces).toHaveLength(3)
      expect(pieces).toEqual(expect.arrayContaining([
        { type: 'king', color: currentPlayer, hasMoved: true },
        { type: 'king', color: defender, hasMoved: true },
        { type: piece, color: currentPlayer, hasMoved: true },
      ]))
      expect(game.gameStatus).toBe('active')
      expect(isKingInCheck(board, defender)).toBe(false)
      const lone = findKingPosition(board, defender)!
      const targets = getValidMoves(board, lone, defender, castlingRights)
      expect(targets.every(square => !getPiece(board, square))).toBe(true)
      expect(castlingRights).toEqual(NO_CASTLING_RIGHTS)
      expect(game.enPassantTarget).toBeNull()
      expect(game.halfMoveClock).toBe(0)
      expect(positionCounts).toEqual({ [generatePositionKey(board, currentPlayer, castlingRights, null)]: 1 })
      expect(parseFen(fen(game))).toEqual({ board, turn: currentPlayer, rights: castlingRights, enPassant: null })
    }
  })

  test.runIf(import.meta.env.MODE === 'benchmark')(`proves every ${piece} start against all legal replies`, () => {
    const mateIn = piece === 'rook' ? rookDistance() : proveWins(piece)
    const symbol = piece === 'queen' ? 'q' : 'r'
    expect(mateIn(parseFen(`K7/7${symbol}/1k6/8/8/8/8/8 b - - 0 1`).board, 'black')).toBe(1)
    // Neither an already checked defender nor two bare kings are a valid start.
    expect(mateIn(parseFen(`K6${symbol}/8/1k6/8/8/8/8/8 b - - 0 1`).board, 'black')).toBe(0)
    expect(mateIn(parseFen('K7/8/1k6/8/8/8/8/8 b - - 0 1').board, 'black')).toBe(0)
    const distances = endgames(piece).map(g => mateIn(g.board, g.currentPlayer))
    expect(Math.min(...distances)).toBeGreaterThan(0)
    expect(Math.max(...distances)).toBeLessThanOrEqual(50)
    console.log('ENDGAME_PROOF=' + JSON.stringify({
      piece, minMoves: Math.min(...distances), maxMoves: Math.max(...distances),
    }))
  })

  test.runIf(import.meta.env.MODE === 'benchmark').each([
    { settings: SETTINGS, method: 'direct' },
    { settings: EASY_MEDIUM, method: 'iterative' },
    { settings: MEDIUM, method: 'iterative' },
    ...(piece === 'rook' ? [{ settings: RESISTANCE, method: 'longest defense' }] : []),
  ])(`converts every ${piece} win at depth $settings.depth ($method)`, async ({ settings }) => {
    const games = endgames(piece)
    const counts = { win: 0, draw: 0, loss: 0 }
    let longestWin = 0
    let totalPlies = 0
    for (const [index, start] of games.entries()) {
      const seed = Math.imul(index + 1, 0x9e3779b9) >>> 0
      const final = 'deadlineMs' in settings
        ? play(start, seed)
        : await playIterative(start, seed, settings, undefined, 'defense' in settings ? rookDistance() : undefined)
      totalPlies += final.moveHistory.length
      const outcome = result(final, start.currentPlayer)
      counts[outcome]++
      if (outcome === 'win') {
        longestWin = Math.max(longestWin, final.moveHistory.length)
        if ('defense' in settings) {
          const moves = rookDistance()(start.board, start.currentPlayer)
          // Finish the sample and print every missed win even on older engines.
          expect.soft(final.moveHistory.length, fen(start)).toBe(2 * moves - 1)
        }
      } else {
        const moves = final.moveHistory.map(m => m.from + m.to).join(' ')
        console.log('ENDGAME_MISS=' + JSON.stringify({
          piece, seed, ...settings, fen: fen(start), moves, outcome,
          status: final.gameStatus, clock: final.halfMoveClock,
        }))
      }
    }
    console.log('ENDGAME_RESULT=' + JSON.stringify({ piece, ...settings, ...counts, totalPlies, longestWin }))
    expect(counts).toEqual({ win: 100, draw: 0, loss: 0 })
  }, 180000)
}

test('plays an actual mate and gives it priority at halfmove 100', () => {
  const start = position({
    a8: { type: 'king', color: 'white', hasMoved: true },
    b6: { type: 'king', color: 'black', hasMoved: true },
    h7: { type: 'rook', color: 'black', hasMoved: true },
  }, 'black', 99)
  const final = play(start, 1)
  expect(final.moveHistory.map(m => m.notation)).toEqual(['Rh8#'])
  expect(final.halfMoveClock).toBe(100)
  expect(result(final, 'black')).toBe('win')
  expect(result(final, 'white')).toBe('loss')
})

test('stalemate is a missed win', () => {
  const start = position({
    a8: { type: 'king', color: 'black', hasMoved: true },
    c6: { type: 'king', color: 'white', hasMoved: true },
    b5: { type: 'queen', color: 'white', hasMoved: true },
  })
  const stalemate = advance(start, { from: 'b5', to: 'b6' })
  expect(stalemate.gameStatus).toBe('stalemate')
  expect(result(stalemate, 'white')).toBe('draw')
})

test('the defender takes a hanging rook and accepts an immediate repetition draw', () => {
  const start = position({
    a8: { type: 'king', color: 'black', hasMoved: true },
    h1: { type: 'king', color: 'white', hasMoved: true },
    a7: { type: 'rook', color: 'white', hasMoved: true },
  }, 'black')
  const capture = defend(start, () => 0.99)
  expect(result(capture, 'white')).toBe('draw')
  expect(capture.moveHistory[0].to).toBe('a7')
  expect(capture.halfMoveClock).toBe(0)

  const quiet = position({
    a8: { type: 'king', color: 'black', hasMoved: true },
    h1: { type: 'king', color: 'white', hasMoved: true },
    h2: { type: 'rook', color: 'white', hasMoved: true },
  }, 'black')
  const move = { from: 'a8', to: 'b8' } as const
  const next = advance(quiet, move)
  const key = generatePositionKey(next.board, 'white', next.castlingRights, null)
  const repeated = defend({ ...quiet, positionCounts: { ...quiet.positionCounts, [key]: 2 } }, () => 0)
  expect(repeated.positionCounts[key]).toBe(3)
  expect(result(repeated, 'white')).toBe('draw')
  expect(result(advance({ ...quiet, halfMoveClock: 99 }, move), 'white')).toBe('draw')
  expect(() => advance(quiet, { from: 'a8', to: 'a5' })).toThrow()
  expect(() => result(quiet, 'white')).toThrow()
})

test.each([
  { piece: 'queen', game: 3, initial: '8/6k1/8/8/8/K7/8/5Q2 w - - 0 1' },
  { piece: 'rook', game: 10, initial: '8/8/8/8/8/3k2K1/4r3/8 b - - 0 1' },
] as const)('Easy-Medium converts seeded $piece ending $game before the 50-move draw', async ({ piece, game, initial }) => {
  const start = endgames(piece)[game - 1]
  expect(fen(start)).toBe(initial)
  // Keep the regression independent of CI load. The opt-in benchmark uses the real clock.
  const final = await playIterative(start, Math.imul(game, 0x9e3779b9) >>> 0, EASY_MEDIUM, { now: () => 0 })
  expect(result(final, start.currentPlayer)).toBe('win')
})

test.each([3, 24])('Medium wins rook game %i against longest resistance within the proven distance', async game => {
  const start = endgames('rook')[game - 1]
  const distance = rookDistance()
  const final = await playIterative(start, 0, RESISTANCE, { now: () => 0 }, distance)
  expect(result(final, start.currentPlayer)).toBe('win')
  expect(final.moveHistory.length).toBe(2 * distance(start.board, start.currentPlayer) - 1)
}, 15000)
