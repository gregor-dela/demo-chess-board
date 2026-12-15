import { describe, expect, it } from 'vitest'
import { formatFen, loadFen, STANDARD_INITIAL_FEN } from '../fen'
import { parseFen } from '../../test/chessTestUtils'

describe('loadFen', () => {
  it('reads the halfmove clock and the fullmove number', () => {
    const loaded = loadFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 5 12')

    expect(loaded.turn).toBe('black')
    expect(loaded.enPassant).toBe('e3')
    expect(loaded.halfMoveClock).toBe(5)
    expect(loaded.fullMoveNumber).toBe(12)
    expect(loaded.rights).toEqual({
      white: { kingSide: true, queenSide: true },
      black: { kingSide: true, queenSide: true },
    })
    expect(loaded.board[4][4]).toEqual({ type: 'pawn', color: 'white', hasMoved: true })
  })

  it('keeps unmoved pawns, the king, and a castling rook unmoved', () => {
    const loaded = loadFen('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1')

    expect(loaded.board[6][0]).toEqual({ type: 'pawn', color: 'white', hasMoved: false })
    expect(loaded.board[1][0]).toEqual({ type: 'pawn', color: 'black', hasMoved: false })
    expect(loaded.board[7][4]).toEqual({ type: 'king', color: 'white', hasMoved: false })
    expect(loaded.board[0][4]).toEqual({ type: 'king', color: 'black', hasMoved: false })
    expect(loaded.board[7][0]).toEqual({ type: 'rook', color: 'white', hasMoved: false })
    expect(loaded.board[7][7]).toEqual({ type: 'rook', color: 'white', hasMoved: false })
    expect(loaded.board[0][0]).toEqual({ type: 'rook', color: 'black', hasMoved: false })
    expect(loaded.board[0][7]).toEqual({ type: 'rook', color: 'black', hasMoved: false })
  })

  it('marks a king or rook as moved when that side has no castling right', () => {
    const loaded = loadFen('r3k2r/8/8/8/8/8/8/R3K2R w K - 0 1')

    expect(loaded.board[7][4]?.hasMoved).toBe(false)
    expect(loaded.board[7][7]?.hasMoved).toBe(false)
    expect(loaded.board[7][0]?.hasMoved).toBe(true)
    expect(loaded.board[0][4]?.hasMoved).toBe(true)
    expect(loaded.board[0][7]?.hasMoved).toBe(true)
    expect(loaded.board[0][0]?.hasMoved).toBe(true)
  })

  it('defaults a missing clock and fullmove number', () => {
    const four = loadFen('8/8/8/8/8/8/8/4K2k w - -')
    expect(four.halfMoveClock).toBe(0)
    expect(four.fullMoveNumber).toBe(1)

    const five = loadFen('8/8/8/8/8/8/8/4K2k w - - 7')
    expect(five.halfMoveClock).toBe(7)
    expect(five.fullMoveNumber).toBe(1)
  })

  it('round-trips all six fields', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 5 12'
    expect(formatFen(loadFen(fen))).toBe(fen)
    expect(formatFen(loadFen(STANDARD_INITIAL_FEN))).toBe(STANDARD_INITIAL_FEN)
  })

  it('exposes the same six fields through parseFen', () => {
    const parsed = parseFen('8/8/8/8/8/8/4k3/4K3 w - - 3 9')
    expect(parsed.halfMoveClock).toBe(3)
    expect(parsed.fullMoveNumber).toBe(9)
  })

  it('rejects a clock, color, or placement that is not a position', () => {
    expect(() => loadFen('8/8/8/8/8/8/8/4K2k w - - x 1')).toThrow(/halfmove/i)
    expect(() => loadFen('8/8/8/8/8/8/8/4K2k w - - 0 0')).toThrow(/fullmove/i)
    expect(() => loadFen('8/8/8/8/8/8/8/4K2k x - - 0 1')).toThrow(/active/i)
    expect(() => loadFen('8/8/8/8/8/8/8/4K2k w - z9 0 1')).toThrow(/en passant/i)
    expect(() => loadFen('8/8/8/4K2k w - - 0 1')).toThrow(/rank/i)
    expect(() => loadFen('9/8/8/8/8/8/8/4K2k w - - 0 1')).toThrow(/file/i)
    expect(() => loadFen('7X/8/8/8/8/8/8/4K2k w - - 0 1')).toThrow(/piece/i)
    expect(() => loadFen('8/8/8/8/8/8/8/4K2k w - - 0 1 extra')).toThrow(/field/i)
    expect(() => loadFen('')).toThrow(/field/i)
  })
})
