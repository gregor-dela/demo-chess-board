import { initialGameState } from '../hooks/gameReducer'
import { applyMoveToState, createMoveFromState } from '../hooks/moveStateHelpers'
import type { GameState } from '../types/chess'
import type { ArchivedGame, ArchivedMove, GameResult, RoomRecord } from './types'

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const GAME_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isGameId(id: string): boolean {
  return GAME_ID.test(id)
}

export function randomGameId(sample: () => number = Math.random): string {
  const alphabet = '0123456789abcdef'
  const take = (count: number) => {
    let value = ''
    for (let index = 0; index < count; index += 1) {
      value += alphabet[Math.abs(Math.floor(sample() * alphabet.length)) % alphabet.length]
    }
    return value
  }
  const variant = alphabet[8 + (Math.abs(Math.floor(sample() * 4)) % 4)]
  return `${take(8)}-${take(4)}-4${take(3)}-${variant}${take(3)}-${take(12)}`
}

function tag(name: string, value: string): string {
  return `[${name} "${value}"]`
}

function fileSan(notation: string): string {
  return notation.replace(/ e\.p\./g, '')
}

function movetext(notations: string[]): string {
  const tokens: string[] = []
  let number = 1
  for (let index = 0; index < notations.length; index += 2) {
    const white = notations[index]
    if (!white) break
    tokens.push(`${number}.`, white)
    const black = notations[index + 1]
    if (black) tokens.push(black)
    number += 1
  }
  return tokens.join(' ')
}

function resultOf(record: RoomRecord): GameResult | null {
  if (record.status === 'white_wins') return '1-0'
  if (record.status === 'black_wins') return '0-1'
  if (record.status === 'draw') return '1/2-1/2'
  return null
}

function archivedMove(move: RoomRecord['game']['moveHistory'][number]): ArchivedMove {
  const promotion = move.promotion
  if (promotion === 'queen' || promotion === 'rook' || promotion === 'bishop' || promotion === 'knight') {
    return { from: move.from, to: move.to, promotion }
  }
  return { from: move.from, to: move.to }
}

export function toArchivedGame(record: RoomRecord, now: number, id: string): ArchivedGame | null {
  const result = resultOf(record)
  if (!result || !record.whiteId || !record.blackId) return null
  const createdAt = new Date(now).toISOString()
  const notations = record.game.moveHistory.map((move) => fileSan(move.notation))
  const lines = [
    tag('Event', 'Casual game'),
    tag('Site', '?'),
    tag('Date', createdAt.slice(0, 10).replace(/-/g, '.')),
    tag('Round', '-'),
    tag('White', 'White'),
    tag('Black', 'Black'),
    tag('Result', result),
  ]
  if (record.resultReason === 'timeout') lines.push(tag('Termination', 'time forfeit'))
  const movesText = movetext(notations)
  const body = movesText ? `${movesText} ${result}` : result
  return {
    id,
    whiteId: record.whiteId,
    blackId: record.blackId,
    result,
    pgnText: `${lines.join('\n')}\n\n${body}\n`,
    fenStart: START_FEN,
    createdAt,
    moves: record.game.moveHistory.map(archivedMove),
  }
}

export function replayPosition(game: Pick<ArchivedGame, 'moves'>, ply: number): GameState {
  const target = Math.max(0, Math.min(ply, game.moves.length))
  let state = structuredClone(initialGameState)
  for (let index = 0; index < target; index += 1) {
    const move = game.moves[index]
    if (!move) throw new Error('Archived move is missing')
    const record = createMoveFromState(state, move.from, move.to, move.promotion, new Date(0))
    if (!record) throw new Error('Archived move is not legal')
    state = applyMoveToState(state, record)
  }
  return {
    ...state,
    selectedSquare: null,
    validMoves: [],
    pendingPromotion: null,
    orientation: 'whiteBottom',
  }
}

export function pgnDownload(game: Pick<ArchivedGame, 'id' | 'pgnText'>): { href: string; filename: string } {
  return {
    href: `data:text/vnd.chess-pgn,${encodeURIComponent(game.pgnText)}`,
    filename: `game-${game.id}.pgn`,
  }
}
