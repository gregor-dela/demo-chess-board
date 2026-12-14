import { describe, expect, it } from 'vitest'
import { initialGameState } from '../../hooks/gameReducer'
import type { GameState, LoadedGame } from '../../types/chess'
import { importPgn, exportPgn } from '../pgn'

const asState = (game: LoadedGame): GameState => ({
  ...initialGameState,
  ...game,
  redoHistory: [],
  redoGroups: [],
})

const importedState = (pgn: string): GameState => {
  const result = importPgn(pgn)
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.error)
  return asState(result.game)
}

const movetextOf = (pgn: string): string => {
  const body = pgn.split('\n\n')[1] ?? ''
  return body
}

describe('PGN import and export', () => {
  it('exports an unplayed game with the seven tag roster and an unfinished result', () => {
    expect(exportPgn(initialGameState)).toBe(`[Event "?"]
[Site "?"]
[Date "????.??.??"]
[Round "?"]
[White "?"]
[Black "?"]
[Result "*"]

*
`)
  })

  it("imports Fool's mate and shows all four plies, then round-trips", () => {
    const state = importedState('1. f3 e5 2. g4 Qh4#')
    expect(state.moveHistory.map((move) => move.notation)).toEqual(['f3', 'e5', 'g4', 'Qh4#'])
    expect(state.gameStatus).toBe('checkmate')
    expect(state.currentPlayer).toBe('white')

    const exported = exportPgn(state)
    expect(exported).toBe(`[Event "?"]
[Site "?"]
[Date "????.??.??"]
[Round "?"]
[White "?"]
[Black "?"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1
`)
    expect(exportPgn(importedState(exported))).toBe(exported)
  })

  it("imports Scholar's mate and shows all seven plies", () => {
    const state = importedState('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#')
    expect(state.moveHistory.map((move) => move.notation)).toEqual([
      'e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#',
    ])
    expect(state.gameStatus).toBe('checkmate')
    expect(exportPgn(state)).toContain('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0')
    expect(exportPgn(state)).toContain('[Result "1-0"]')
  })

  it('keeps en passant on the board as exd6 e.p. and writes exd6 in the file', () => {
    const state = importedState(`[SetUp "1"]
[FEN "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1"]

1. exd6 *`)
    expect(state.moveHistory[0].notation).toBe('exd6 e.p.')
    expect(state.moveHistory[0].isEnPassant).toBe(true)
    expect(state.board[2][3]?.type).toBe('pawn')
    expect(state.board[3][3]).toBeNull()

    const file = exportPgn(state)
    const moves = movetextOf(file)
    expect(moves).toContain('exd6')
    expect(moves).not.toContain('e.p.')
    expect(file).toContain('[SetUp "1"]')
    expect(file).toContain('[FEN "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1"]')
    expect(exportPgn(importedState(file))).toBe(file)
  })

  it('imports an underpromotion and an ambiguous knight move', () => {
    const promoted = importedState(`[FEN "7k/P7/8/8/8/8/8/4K3 w - - 0 30"]

30. a8=N *`)
    expect(promoted.moveHistory[0].notation).toBe('a8=N')
    expect(promoted.moveHistory[0].promotion).toBe('knight')
    expect(promoted.board[0][0]?.type).toBe('knight')
    expect(exportPgn(promoted)).toContain('30. a8=N')

    const fromAlgebraic = importedState(`[FEN "7k/P7/8/8/8/8/8/4K3 w - - 0 30"]

30. a8N *`)
    expect(exportPgn(fromAlgebraic)).toBe(exportPgn(promoted))

    const knight = importedState(`[FEN "4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1"]

1. Nbd2 *`)
    expect(knight.moveHistory[0].from).toBe('b1')
    expect(knight.moveHistory[0].to).toBe('d2')
    expect(knight.moveHistory[0].notation).toBe('Nbd2')

    const other = importedState(`[FEN "4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1"]

1. Nfd2 *`)
    expect(other.moveHistory[0].from).toBe('f3')
  })

  it('imports a black-to-move position and numbers the file from that fullmove', () => {
    const state = importedState(`[Event "Club"]
[White "Ada"]
[Black "Grace"]
[FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"]

1...c5 2.Nf3 Nc6 *`)
    expect(state.currentPlayer).toBe('white')
    expect(state.moveHistory.map((move) => move.notation)).toEqual(['c5', 'Nf3', 'Nc6'])
    expect(state.pgnHeaders).toEqual({
      event: 'Club',
      site: '?',
      date: '????.??.??',
      round: '?',
      white: 'Ada',
      black: 'Grace',
    })
    expect(state.startFullMove).toBe(1)
    expect(state.halfMoveClock).toBe(2)
    const exported = exportPgn(state)
    expect(exported).toContain('[Event "Club"]')
    expect(exported).toContain('[White "Ada"]')
    expect(exported).toContain('[Black "Grace"]')
    expect(exported).toContain('1... c5 2. Nf3 Nc6 *')
    expect(exportPgn(importedState(exported))).toBe(exported)
  })

  it('keeps a non-zero halfmove clock and fullmove number from the starting FEN', () => {
    const state = importedState('[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 40 12"]\n\n*')
    expect(state.halfMoveClock).toBe(40)
    expect(state.startFullMove).toBe(12)
    expect(state.moveHistory).toHaveLength(0)
    expect(state.startFen).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 40 12')
    expect(exportPgn(state)).toContain('[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 40 12"]')
  })

  it('accepts comments, glyphs, percent lines, and castling written with zeroes', () => {
    const quiet = importedState('1. e4! {best by test} e5? 2. Nf3$1 *')
    expect(quiet.moveHistory.map((move) => move.notation)).toEqual(['e4', 'e5', 'Nf3'])

    const castle = importedState(`[FEN "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1"]
% comment
1. 0-0 *`)
    expect(castle.moveHistory[0].notation).toBe('O-O')
    expect(castle.moveHistory[0].to).toBe('g1')
  })

  it('rejects a variation, a second game, a null move, and a bad result before returning a game', () => {
    expect(importPgn('1. e4 e5 (1... c5) 2. Nf3 *')).toEqual({
      ok: false,
      error: 'Variations are not supported.',
    })
    expect(importPgn('[Event "A"]\n\n1. e4 *\n\n[Event "B"]\n\n1. d4 *')).toEqual({
      ok: false,
      error: 'Multiple games are not supported.',
    })
    expect(importPgn('1. e4 -- *')).toEqual({
      ok: false,
      error: 'Null moves are not supported.',
    })
    expect(importPgn('1. f3 e5 2. g4 Qh4# 1-0')).toEqual({
      ok: false,
      error: 'The result does not match the position.',
    })
    expect(importPgn('1. e5 *')).toEqual({
      ok: false,
      error: 'Illegal move: e5',
    })
    expect(importPgn('[FEN "4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1"]\n\n1. Nd2 *')).toEqual({
      ok: false,
      error: 'Illegal move: Nd2',
    })
    expect(importPgn('')).toEqual({ ok: false, error: 'Enter a PGN to import.' })
    expect(importPgn('{unterminated')).toEqual({ ok: false, error: 'This PGN could not be read.' })
    expect(importPgn('[FEN "not a fen"]\n\n*')).toEqual({
      ok: false,
      error: 'The starting position could not be read.',
    })
    expect(importPgn('1. e4 * e5')).toEqual({ ok: false, error: 'This PGN could not be read.' })
    expect(importPgn('1. foo *')).toEqual({ ok: false, error: 'This PGN could not be read.' })
  })

  it('escapes quotes in tag values and preserves them on the next export', () => {
    const state = importedState('[Event "Say \\"hi\\""]\n\n1. e4 *')
    expect(state.pgnHeaders.event).toBe('Say "hi"')
    const exported = exportPgn(state)
    expect(exported).toContain('[Event "Say \\"hi\\""]')
    expect(exportPgn(importedState(exported))).toBe(exported)
  })
})
