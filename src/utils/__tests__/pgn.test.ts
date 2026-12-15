import { describe, expect, it } from 'vitest'
import { initialGameState } from '../../hooks/gameReducer'
import { applyMoveToState, createMoveFromState } from '../../hooks/moveStateHelpers'
import { GameState, PieceType, Square } from '../../types/chess'
import { exportPgn, loadPgn } from '../pgn'

const NOW = new Date('2026-12-15T12:00:00Z')

const play = (
  moves: Array<{ from: Square; to: Square; promotion?: PieceType }>,
  base: GameState = initialGameState
): GameState => {
  let state = base
  for (const move of moves) {
    const record = createMoveFromState(state, move.from, move.to, move.promotion, NOW)
    if (!record) throw new Error(`no piece on ${move.from}`)
    state = applyMoveToState(state, record)
  }
  return state
}

describe('exportPgn', () => {
  it('writes the seven tag roster and an unfinished result for the starting position', () => {
    const pgn = exportPgn(initialGameState, { now: NOW })

    expect(pgn).toContain('[Event "Demo Chess Board"]')
    expect(pgn).toContain('[Site "Local"]')
    expect(pgn).toContain('[Date "2026.12.15"]')
    expect(pgn).toContain('[Round "-"]')
    expect(pgn).toContain('[White "White"]')
    expect(pgn).toContain('[Black "Black"]')
    expect(pgn).toContain('[Result "*"]')
    expect(pgn.trim().endsWith('*')).toBe(true)
  })

  it('numbers SAN moves and omits the nonstandard en passant mark', () => {
    const state = play([
      { from: 'e2', to: 'e4' },
      { from: 'a7', to: 'a6' },
      { from: 'e4', to: 'e5' },
      { from: 'd7', to: 'd5' },
      { from: 'e5', to: 'd6' },
    ])

    const pgn = exportPgn(state, { now: NOW })

    expect(pgn).toContain('1. e4 a6 2. e5 d5 3. exd6')
    expect(pgn).not.toContain('e.p.')
    expect(pgn).toContain('[Result "*"]')
  })

  it('names the computer when it is playing that color', () => {
    const state: GameState = {
      ...initialGameState,
      mode: 'pvai',
      aiSettings: { ...initialGameState.aiSettings, aiPlays: 'white' },
    }

    const pgn = exportPgn(state, { now: NOW })

    expect(pgn).toContain('[White "Computer"]')
    expect(pgn).toContain('[Black "Black"]')
  })

  it('records 1-0 after scholar\'s mate', () => {
    const state = play([
      { from: 'e2', to: 'e4' },
      { from: 'e7', to: 'e5' },
      { from: 'd1', to: 'h5' },
      { from: 'b8', to: 'c6' },
      { from: 'f1', to: 'c4' },
      { from: 'g8', to: 'f6' },
      { from: 'h5', to: 'f7' },
    ])

    const pgn = exportPgn(state, { now: NOW })

    expect(state.gameStatus).toBe('checkmate')
    expect(pgn).toContain('[Result "1-0"]')
    expect(pgn).toContain('Qxf7#')
    expect(pgn.trim().endsWith('1-0')).toBe(true)
  })

  it('records a draw result for stalemate and the 50-move draw', () => {
    expect(exportPgn({ ...initialGameState, gameStatus: 'stalemate' }, { now: NOW })).toContain('[Result "1/2-1/2"]')
    expect(exportPgn({ ...initialGameState, gameStatus: 'draw' }, { now: NOW })).toContain('[Result "1/2-1/2"]')
    expect(exportPgn({ ...initialGameState, gameStatus: 'checkmate', currentPlayer: 'white' }, { now: NOW })).toContain('[Result "0-1"]')
  })

  it('names the computer when it plays black', () => {
    const state: GameState = {
      ...initialGameState,
      mode: 'pvai',
      aiSettings: { ...initialGameState.aiSettings, aiPlays: 'black' },
    }
    const pgn = exportPgn(state, { now: NOW })
    expect(pgn).toContain('[White "White"]')
    expect(pgn).toContain('[Black "Computer"]')
  })
})

const squares = (moves: { from: string; to: string }[]) => moves.map((move) => move.from + move.to)

describe('loadPgn', () => {
  it('replays a saved game onto the same squares', () => {
    const played = play([
      { from: 'e2', to: 'e4' },
      { from: 'a7', to: 'a6' },
      { from: 'e4', to: 'e5' },
      { from: 'd7', to: 'd5' },
      { from: 'e5', to: 'd6' },
      { from: 'g8', to: 'f6' },
      { from: 'g1', to: 'f3' },
      { from: 'b8', to: 'c6' },
      { from: 'f1', to: 'c4' },
      { from: 'e7', to: 'e6' },
      { from: 'e1', to: 'g1' },
    ])
    const loaded = loadPgn(exportPgn(played, { now: NOW }), { now: NOW })

    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(squares(loaded.position.moveHistory)).toEqual(squares(played.moveHistory))
    expect(loaded.position.gameStatus).toBe(played.gameStatus)
    expect(loaded.position.moveHistory[0]?.timestamp).toEqual(NOW)
    expect(loaded.position).not.toHaveProperty('boardTheme')
  })

  it('accepts zero castling, comments, NAGs, and a skipped variation', () => {
    const loaded = loadPgn(`
      [Event "Casual"]
      1. e4 {book} e5 $1 2. Nf3 Nc6 3. Bc4 Nf6 4. 0-0 (4. d3 d6) Bc5 5. Re1 0-0 *
    `, { now: NOW })

    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(loaded.position.moveHistory).toHaveLength(10)
    expect(loaded.position.moveHistory[6]).toMatchObject({ from: 'e1', to: 'g1' })
    expect(loaded.position.moveHistory[9]).toMatchObject({ from: 'e8', to: 'g8' })
    expect(squares(loaded.position.moveHistory)).not.toContain('d2d3')
    expect(loaded.tags.Event).toBe('Casual')
  })

  it('loads only the first game from a multi-game file', () => {
    const loaded = loadPgn('1. e4 e5 *\n\n[Event "Second"]\n\n1. d4 *\n', { now: NOW })

    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(squares(loaded.position.moveHistory)).toEqual(['e2e4', 'e7e5'])
    expect(loaded.games).toBe(2)
  })

  it('rejects an illegal move with a code, ply, and token', () => {
    const loaded = loadPgn('1. e4 Ne9 *', { now: NOW })
    expect(loaded.ok).toBe(false)
    if (loaded.ok) return
    expect(loaded.failure).toEqual({ code: 'illegal-move', ply: 2, token: 'Ne9' })
  })

  it('treats a result-only file as the starting position', () => {
    const loaded = loadPgn('[Event "Demo Chess Board"]\n\n*\n', { now: NOW })
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(loaded.position.moveHistory).toHaveLength(0)
    expect(loaded.position.currentPlayer).toBe('white')
  })

  it('keeps reading after a stray parenthesis', () => {
    const loaded = loadPgn('1. e4 e5) 2. Nf3 *', { now: NOW })
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(loaded.position.moveHistory.map((move) => move.from + move.to)).toEqual(['e2e4', 'e7e5', 'g1f3'])
  })

  it('ignores a parenthesis that sits inside a variation comment', () => {
    const loaded = loadPgn('1. e4 e5 (1... c5 {Sicilian)} ) 2. Nf3 *', { now: NOW })
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(loaded.position.moveHistory.map((move) => move.from + move.to)).toEqual(['e2e4', 'e7e5', 'g1f3'])
  })

  it('ignores a semicolon comment that runs to the end of the file', () => {
    const loaded = loadPgn('1. e4 e5; rest of the line is a comment', { now: NOW })
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(loaded.position.moveHistory.map((move) => move.from + move.to)).toEqual(['e2e4', 'e7e5'])
  })

  it('rejects a blank file', () => {
    const loaded = loadPgn('   \n', { now: NOW })
    expect(loaded.ok).toBe(false)
    if (loaded.ok) return
    expect(loaded.failure).toEqual({ code: 'empty' })
  })

  it('rejects a non-standard start instead of replaying it from the initial board', () => {
    const loaded = loadPgn('[SetUp "1"]\n[FEN "8/8/8/8/8/8/8/4K2k w - - 0 1"]\n\n1. Ke2 *\n', { now: NOW })
    expect(loaded.ok).toBe(false)
    if (loaded.ok) return
    expect(loaded.failure).toEqual({ code: 'unsupported-start' })
  })

  it('disambiguates Nbd2 when both knights can move to d2', () => {
    const loaded = loadPgn('1. Nf3 Nf6 2. d3 Nc6 3. Nbd2 *', { now: NOW })
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(loaded.position.moveHistory[4]).toMatchObject({ from: 'b1', to: 'd2' })
  })

  it('promotes to the piece named in SAN', () => {
    const loaded = loadPgn('1. a4 b5 2. axb5 a6 3. bxa6 Nf6 4. a7 Ng8 5. axb8=N *', { now: NOW })
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    const last = loaded.position.moveHistory[loaded.position.moveHistory.length - 1]
    expect(last).toMatchObject({ from: 'a7', to: 'b8', promotion: 'knight' })
  })

  it('wraps a long movetext and still round-trips', () => {
    const source = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 *'
    const loaded = loadPgn(source, { now: NOW })
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    const exported = exportPgn({ ...initialGameState, ...loaded.position }, { now: NOW })
    const movetext = exported.split('\n\n')[1] ?? ''
    for (const line of movetext.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(80)
    }
    const again = loadPgn(exported, { now: NOW })
    expect(again.ok).toBe(true)
    if (!again.ok) return
    expect(squares(again.position.moveHistory)).toEqual(squares(loaded.position.moveHistory))
  })
})
