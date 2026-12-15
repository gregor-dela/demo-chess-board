import { loadFen } from '../fen'

describe('six-field FEN loader', () => {
  it('reads the halfmove clock and fullmove number', () => {
    const loaded = loadFen('4k3/8/8/8/8/8/8/4K2R w - - 99 80')

    expect(loaded.halfMoveClock).toBe(99)
    expect(loaded.fullMoveNumber).toBe(80)
    expect(loaded.turn).toBe('white')
    expect(loaded.enPassantTarget).toBeNull()
    expect(loaded.board[7][7]).toMatchObject({ type: 'rook', color: 'white' })
    expect(loaded.board[0][4]).toMatchObject({ type: 'king', color: 'black' })
  })

  it('keeps the king and rooks unmoved when castling rights say they have not moved', () => {
    const loaded = loadFen('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1')

    expect(loaded.castlingRights.white).toEqual({ kingSide: true, queenSide: true })
    expect(loaded.board[7][4]).toMatchObject({ type: 'king', hasMoved: false })
    expect(loaded.board[7][0]).toMatchObject({ type: 'rook', hasMoved: false })
    expect(loaded.board[7][7]).toMatchObject({ type: 'rook', hasMoved: false })
  })

  it('rejects a FEN that does not have six fields', () => {
    expect(() => loadFen('4k3/8/8/8/8/8/8/4K2R w - -')).toThrow(/six/i)
  })
})
