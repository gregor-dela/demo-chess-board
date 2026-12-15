import { applyMoveToState, createMoveFromState, isLegalMoveForTurn } from '../../hooks/moveStateHelpers'
import { position } from '../../test/chessTestUtils'
import type { EngineMove, GameState, PieceColor } from '../../types/chess'
import { getSquareFromCoordinates } from '../../utils/board'
import { generatePositionKey } from '../../utils/chessUtils'
import { findKingPosition, getValidMoves, isKingInCheck } from '../../utils/moveValidation'
import { computeBestMoveProgress, resetTranspositionTable, type ComputeBestMoveOptions } from '../ai'
import { resetSearchGlobals, search } from '../search'
import { monotonicNow } from '../searchLimits'
import type { TTEntry } from '../zobrist'

export const SETTINGS = { sampleSeed: 68, depth: 3, deadlineMs: 5000 } as const

function random(seed: number) {
  return () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 2 ** 32
  }
}

export function fen(state: GameState) {
  const { board, currentPlayer, castlingRights, enPassantTarget, halfMoveClock } = state
  const key = generatePositionKey(board, currentPlayer, castlingRights, enPassantTarget)
  return key.replace(/\.+/g, dots => String(dots.length)).replace(/:/g, ' ') + ` ${halfMoveClock} 1`
}

export function endgames(type: 'queen' | 'rook'): GameState[] {
  const draw = random(SETTINGS.sampleSeed)
  const square = () => getSquareFromCoordinates(Math.floor(draw() * 8), Math.floor(draw() * 8))
  const games: GameState[] = []
  const seen = new Set<string>()
  for (let attempt = 0; games.length < 100; attempt++) {
    if (attempt === 1000) throw new Error(`Insufficient legal ${type} starts`)
    const king = square()
    const major = square()
    const lone = square()
    if (king === major || king === lone || major === lone) continue
    const geometry = king + major + lone
    if (seen.has(geometry)) continue
    const color = games.length % 2 === 0 ? 'white' : 'black'
    const defender = color === 'white' ? 'black' : 'white'
    const game = position({
      [king]: { type: 'king', color, hasMoved: true },
      [major]: { type, color, hasMoved: true },
      [lone]: { type: 'king', color: defender, hasMoved: true },
    }, color)
    // Elementary forced wins, with no check left by the last mover or hanging major.
    if (game.gameStatus !== 'active' || isKingInCheck(game.board, defender)) continue
    if (getValidMoves(game.board, lone, defender, game.castlingRights).includes(major)) continue
    seen.add(geometry)
    games.push(game)
  }
  return games
}

export function advance(state: GameState, move: EngineMove): GameState {
  if (!isLegalMoveForTurn(state, move)) throw new Error(`Illegal move ${move.from}${move.to} at ${fen(state)}`)
  const record = createMoveFromState(state, move.from, move.to, undefined, new Date(state.moveHistory.length))
  if (!record) throw new Error('Missing piece')
  const next = applyMoveToState(state, record)
  if (next.currentPlayer === state.currentPlayer) throw new Error('Move was not applied')
  return next
}

type Distance = (board: GameState['board'], attacker: PieceColor) => number

export function defend(state: GameState, draw: () => number, distance?: Distance): GameState {
  const { board, currentPlayer, castlingRights, enPassantTarget } = state
  const from = findKingPosition(board, currentPlayer)
  if (!from) throw new Error('Missing king')
  const replies = getValidMoves(board, from, currentPlayer, castlingRights, enPassantTarget)
    .sort().map(to => advance(state, { from, to }))
  if (!replies.length) throw new Error('No legal defense')
  const immediate = replies.find(reply => reply.gameStatus === 'draw')
  if (immediate) return immediate
  if (!distance) return replies[Math.floor(draw() * replies.length)]
  // Stable sort keeps alphabetic destination order on equal distances.
  return replies.sort((a, b) => distance(b.board, b.currentPlayer) - distance(a.board, a.currentPlayer))[0]
}

export function play(start: GameState, seed: number): GameState {
  const draw = random(seed)
  resetSearchGlobals()
  const tt = new Map<bigint, TTEntry>()
  let game = start
  while (game.gameStatus === 'active' || game.gameStatus === 'check') {
    if (game.moveHistory.length >= 100) throw new Error('Game still live after 100 plies')
    if (game.currentPlayer !== start.currentPlayer) {
      game = defend(game, draw)
      continue
    }
    const { board, currentPlayer, castlingRights, enPassantTarget, halfMoveClock, positionCounts } = game
    const { move } = search(
      board, currentPlayer, castlingRights, enPassantTarget, SETTINGS.depth, -Infinity, Infinity, tt, 0,
      halfMoveClock, { history: positionCounts, path: new Map(), rootToken: game.moveHistory.length },
      { now: monotonicNow, deadline: monotonicNow() + SETTINGS.deadlineMs }
    )
    if (!move) throw new Error(`No engine move at ${fen(game)}`)
    game = advance(game, move)
  }
  return game
}

export const EASY_MEDIUM = { sampleSeed: SETTINGS.sampleSeed, depth: 2, moveTimeMs: 1200, style: 'balanced' } as const

export const MEDIUM = { ...EASY_MEDIUM, depth: 3 } as const
export const RESISTANCE = { ...MEDIUM, defense: 'longest' } as const

export async function playIterative(
  start: GameState, seed: number, settings: typeof EASY_MEDIUM | typeof MEDIUM,
  options?: ComputeBestMoveOptions, distance?: Distance
): Promise<GameState> {
  const draw = random(seed)
  const { depth, moveTimeMs, style } = settings
  let game: GameState = { ...start, mode: 'pvai', aiSettings: { aiPlays: start.currentPlayer, depth, moveTimeMs, style } }
  resetTranspositionTable()
  try {
    while (game.gameStatus === 'active' || game.gameStatus === 'check') {
      if (game.moveHistory.length >= 100) throw new Error('Game still live after 100 plies')
      if (game.currentPlayer !== start.currentPlayer) {
        game = defend(game, draw, distance)
        continue
      }
      let last
      for await (const progress of computeBestMoveProgress(game, depth, moveTimeMs, options)) last = progress
      if (!last?.bestMove || last.depth !== depth || last.source !== 'search') {
        throw new Error(`Incomplete search at ${fen(game)}`)
      }
      game = advance(game, last.bestMove)
    }
    return game
  } finally {
    resetTranspositionTable()
  }
}

export function result(final: GameState, attacker: PieceColor) {
  switch (final.gameStatus) {
    case 'checkmate': return final.currentPlayer === attacker ? 'loss' : 'win'
    case 'draw':
    case 'stalemate': return 'draw'
    default: throw new Error('Game is not over')
  }
}
