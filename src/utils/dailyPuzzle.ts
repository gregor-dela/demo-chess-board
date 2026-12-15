import type { Board, CastlingRights, ChessPiece, PieceColor, PieceType, Square } from '../types/chess'
import { getPieceAtSquare } from './board'
import { applyEngineMove } from './chessUtils'
import { getValidMoves, isCheckmate } from './moveValidation'
import {
  loadOrCreatePlayer,
  writeDailyPuzzle,
  type DailyPuzzleProgress,
  type PlayerStorage,
} from './playerIdentity'

export type PuzzleDifficulty = 'easy' | 'medium' | 'hard'

export const PUZZLE_DIFFICULTIES: PuzzleDifficulty[] = ['easy', 'medium', 'hard']

export const DIFFICULTY_LABEL: Record<PuzzleDifficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
}

export interface PuzzleMove {
  from: Square
  to: Square
}

export interface TacticalPuzzle {
  id: string
  difficulty: PuzzleDifficulty
  fen: string
  setup: PuzzleMove
  line: PuzzleMove[]
  mateIn: 1 | 2 | 3
}

export interface PuzzlePosition {
  board: Board
  turn: PieceColor
  rights: CastlingRights
  enPassant: Square | null
}

export interface PuzzleAttempt {
  ply: number
  solved: boolean
  hint: PuzzleMove | null
  feedback: 'idle' | 'try-again' | 'win'
}

export interface OpenPuzzle {
  puzzle: TacticalPuzzle
  position: PuzzlePosition
  solver: PieceColor
  date: string
  attempt: PuzzleAttempt
}

const NO_RIGHTS: CastlingRights = {
  white: { kingSide: false, queenSide: false },
  black: { kingSide: false, queenSide: false },
}

const PIECE_BY_LETTER: Record<string, PieceType> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}

const CATALOG: TacticalPuzzle[] = [
  {
    id: 'queen-corner',
    difficulty: 'easy',
    fen: '7k/p4Q2/6K1/8/8/8/8/8 b - - 0 1',
    setup: { from: 'a7', to: 'a6' },
    line: [{ from: 'f7', to: 'g7' }],
    mateIn: 1,
  },
  {
    id: 'back-rank',
    difficulty: 'easy',
    fen: '6k1/5ppp/8/8/8/7n/8/4Q1K1 b - - 0 1',
    setup: { from: 'h3', to: 'f2' },
    line: [{ from: 'e1', to: 'e8' }],
    mateIn: 1,
  },
  {
    id: 'king-step',
    difficulty: 'medium',
    fen: '7k/p7/8/5K2/8/8/8/3Q4 b - - 0 1',
    setup: { from: 'a7', to: 'a6' },
    line: [
      { from: 'f5', to: 'g6' },
      { from: 'h8', to: 'g8' },
      { from: 'd1', to: 'd8' },
    ],
    mateIn: 2,
  },
  {
    id: 'queen-ladder',
    difficulty: 'medium',
    fen: '7k/p7/8/6K1/8/8/8/6Q1 b - - 0 1',
    setup: { from: 'a7', to: 'a6' },
    line: [
      { from: 'g5', to: 'f6' },
      { from: 'h8', to: 'h7' },
      { from: 'g1', to: 'g7' },
    ],
    mateIn: 2,
  },
  {
    id: 'edge-mate',
    difficulty: 'hard',
    fen: '7k/pQ6/8/8/4K3/8/8/8 b - - 0 1',
    setup: { from: 'a7', to: 'a6' },
    line: [
      { from: 'e4', to: 'e5' },
      { from: 'h8', to: 'g8' },
      { from: 'e5', to: 'f6' },
      { from: 'g8', to: 'f8' },
      { from: 'b7', to: 'f7' },
    ],
    mateIn: 3,
  },
  {
    id: 'box-mate',
    difficulty: 'hard',
    fen: '7k/p7/8/8/4K3/8/6Q1/8 b - - 0 1',
    setup: { from: 'a7', to: 'a6' },
    line: [
      { from: 'e4', to: 'e5' },
      { from: 'h8', to: 'h7' },
      { from: 'e5', to: 'f6' },
      { from: 'h7', to: 'h8' },
      { from: 'g2', to: 'g7' },
    ],
    mateIn: 3,
  },
]

export function listedPuzzles(): readonly TacticalPuzzle[] {
  return CATALOG
}

function emptyBoard(): Board {
  return Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => null))
}

function pieceFromFen(symbol: string): ChessPiece {
  const type = PIECE_BY_LETTER[symbol.toLowerCase()]
  if (!type) throw new Error(`Unknown piece ${symbol}`)
  return { type, color: symbol === symbol.toUpperCase() ? 'white' : 'black', hasMoved: true }
}

function parsePlacement(fen: string): PuzzlePosition {
  const [placement, active] = fen.trim().split(/\s+/)
  const board = emptyBoard()
  const ranks = placement.split('/')
  for (let rank = 0; rank < ranks.length; rank++) {
    let file = 0
    for (const symbol of ranks[rank]) {
      if (symbol >= '1' && symbol <= '8') {
        file += Number(symbol)
      } else {
        board[rank][file] = pieceFromFen(symbol)
        file += 1
      }
    }
  }
  return {
    board,
    turn: active === 'b' ? 'black' : 'white',
    rights: NO_RIGHTS,
    enPassant: null,
  }
}

function sameMove(a: PuzzleMove, b: PuzzleMove): boolean {
  return a.from === b.from && a.to === b.to
}

function applyMove(position: PuzzlePosition, move: PuzzleMove): PuzzlePosition | null {
  const piece = getPieceAtSquare(position.board, move.from)
  if (!piece || piece.color !== position.turn) return null
  const legal = getValidMoves(position.board, move.from, position.turn, position.rights, position.enPassant)
  if (!legal.includes(move.to)) return null
  const applied = applyEngineMove(
    position.board,
    move.from,
    move.to,
    position.rights,
    position.enPassant,
    { applyPromotion: true, promotionPiece: 'queen' }
  )
  if (!applied) return null
  return {
    board: applied.board,
    turn: position.turn === 'white' ? 'black' : 'white',
    rights: applied.nextRights,
    enPassant: applied.nextEnPassant,
  }
}

function isMate(position: PuzzlePosition): boolean {
  return isCheckmate(position.board, position.turn, position.rights, position.enPassant)
}

function freshAttempt(): PuzzleAttempt {
  return { ply: 0, solved: false, hint: null, feedback: 'idle' }
}

export function utcDateKey(date: Date): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function puzzleIndex(date: string): number {
  const [year, month, day] = date.split('-').map(Number)
  const epoch = Date.UTC(2026, 0, 1)
  return Math.round((Date.UTC(year, month - 1, day) - epoch) / 86_400_000)
}

function previousUtcDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  const utc = new Date(Date.UTC(year, month - 1, day))
  utc.setUTCDate(utc.getUTCDate() - 1)
  return utcDateKey(utc)
}

export function puzzleForDate(date: string, difficulty: PuzzleDifficulty): TacticalPuzzle {
  const pool = CATALOG.filter((puzzle) => puzzle.difficulty === difficulty)
  const index = puzzleIndex(date) % pool.length
  const normalized = index < 0 ? index + pool.length : index
  return pool[normalized]
}

export function openPuzzle(date: string, difficulty: PuzzleDifficulty): OpenPuzzle {
  const puzzle = puzzleForDate(date, difficulty)
  const position = applyMove(parsePlacement(puzzle.fen), puzzle.setup)
  if (!position) throw new Error(`Illegal setup for ${puzzle.id}`)
  return {
    puzzle,
    position,
    solver: position.turn,
    date,
    attempt: freshAttempt(),
  }
}

export function puzzleTask(open: OpenPuzzle): string {
  const side = open.solver === 'white' ? 'White' : 'Black'
  return `Mate in ${open.puzzle.mateIn} for ${side}`
}

export function puzzleTitle(open: OpenPuzzle, today: string): string {
  return open.date === today ? "Today's puzzle" : `Puzzle for ${open.date}`
}

export function hintText(move: PuzzleMove): string {
  return `Move from ${move.from} to ${move.to}`
}

export function requestHint(open: OpenPuzzle): OpenPuzzle {
  if (open.attempt.solved) return open
  return {
    ...open,
    attempt: { ...open.attempt, hint: open.puzzle.line[open.attempt.ply] ?? null },
  }
}

function missed(open: OpenPuzzle): OpenPuzzle {
  return { ...open, attempt: { ...open.attempt, feedback: 'try-again' } }
}

export function playMove(open: OpenPuzzle, move: PuzzleMove): OpenPuzzle {
  if (open.attempt.solved) return open
  const expected = open.puzzle.line[open.attempt.ply]
  const next = applyMove(open.position, move)
  if (!next || !expected) return missed(open)

  const last = open.attempt.ply === open.puzzle.line.length - 1
  if (last) {
    if (!isMate(next)) return missed(open)
    return {
      ...open,
      position: next,
      attempt: { ply: open.attempt.ply + 1, solved: true, hint: null, feedback: 'win' },
    }
  }

  if (!sameMove(move, expected)) return missed(open)
  const reply = open.puzzle.line[open.attempt.ply + 1]
  const afterReply = applyMove(next, reply)
  if (!afterReply) return missed(open)
  return {
    ...open,
    position: afterReply,
    attempt: { ply: open.attempt.ply + 2, solved: false, hint: null, feedback: 'idle' },
  }
}

export function creditStreak(progress: DailyPuzzleProgress, date: string): DailyPuzzleProgress {
  if (progress.lastSolvedDate === date) return progress
  if (progress.lastSolvedDate === previousUtcDate(date)) {
    return { streak: progress.streak + 1, lastSolvedDate: date }
  }
  return { streak: 1, lastSolvedDate: date }
}

export function activeStreak(progress: DailyPuzzleProgress, today: string): number {
  if (progress.lastSolvedDate === today || progress.lastSolvedDate === previousUtcDate(today)) {
    return progress.streak
  }
  return 0
}

export function fireBadge(streak: number): string | null {
  return streak >= 7 ? '7-day streak' : null
}

export function streakLabel(streak: number): string {
  return streak === 1 ? '1 day in a row' : `${streak} days in a row`
}

export function recentDates(today: string): string[] {
  const dates = [today]
  let cursor = today
  for (let i = 0; i < 6; i++) {
    cursor = previousUtcDate(cursor)
    dates.push(cursor)
  }
  return dates
}

const EMPTY_STREAK: DailyPuzzleProgress = { streak: 0, lastSolvedDate: null }

export function loadStreak(storage: PlayerStorage): DailyPuzzleProgress {
  return loadOrCreatePlayer(storage, () => crypto.randomUUID()).dailyPuzzle ?? EMPTY_STREAK
}

export function storeStreak(storage: PlayerStorage, progress: DailyPuzzleProgress): void {
  writeDailyPuzzle(storage, progress, () => crypto.randomUUID())
}
