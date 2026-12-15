import { useState } from 'react'
import type { BoardTheme, GameState, MovePreview, Square } from '../types/chess'
import { getPieceAtSquare } from '../utils/board'
import {
  DIFFICULTY_LABEL,
  PUZZLE_DIFFICULTIES,
  activeStreak,
  creditStreak,
  fireBadge,
  hintText,
  loadStreak,
  openPuzzle,
  playMove,
  puzzleTask,
  puzzleTitle,
  recentDates,
  requestHint,
  storeStreak,
  streakLabel,
  utcDateKey,
  type OpenPuzzle,
  type PuzzleDifficulty,
} from '../utils/dailyPuzzle'
import type { PlayerStorage } from '../utils/playerIdentity'
import { getValidMoves } from '../utils/moveValidation'
import { initialGameState } from './gameReducer'

function browserStorage(): PlayerStorage {
  return window.localStorage
}

export interface PuzzleBoardView {
  gameState: GameState
  previewMove: MovePreview | null
  onSquareClick: (square: Square) => void
  onPieceDrop: (from: Square, to: Square) => void
  onDeselect: () => void
}

export function useDailyPuzzle(storage?: PlayerStorage) {
  const resolved = storage ?? browserStorage()
  const today = utcDateKey(new Date())
  const [solving, setSolving] = useState(false)
  const [open, setOpen] = useState<OpenPuzzle>(() => openPuzzle(today, 'easy'))
  const [selected, setSelected] = useState<Square | null>(null)
  const [streak, setStreak] = useState(() => loadStreak(resolved))

  const replace = (nextDate: string, nextDifficulty: PuzzleDifficulty) => {
    setOpen(openPuzzle(nextDate, nextDifficulty))
    setSelected(null)
  }

  const validMoves =
    selected && !open.attempt.solved
      ? getValidMoves(open.position.board, selected, open.position.turn, open.position.rights, open.position.enPassant)
      : []

  const commit = (next: OpenPuzzle) => {
    const justSolved = next.attempt.solved && !open.attempt.solved
    setOpen(next)
    setSelected(null)
    const day = utcDateKey(new Date())
    if (!justSolved || next.date !== day) return
    const credited = creditStreak(streak, day)
    setStreak(credited)
    storeStreak(resolved, credited)
  }

  const onSquareClick = (square: Square) => {
    if (open.attempt.solved) return
    if (selected && validMoves.includes(square)) {
      commit(playMove(open, { from: selected, to: square }))
      return
    }
    const piece = getPieceAtSquare(open.position.board, square)
    if (piece && piece.color === open.solver && piece.color === open.position.turn) {
      setSelected(square)
      return
    }
    setSelected(null)
  }

  const onPieceDrop = (from: Square, to: Square) => {
    if (open.attempt.solved) return
    commit(playMove(open, { from, to }))
  }

  const onDeselect = () => setSelected(null)
  const shownStreak = activeStreak(streak, today)

  const view = (boardTheme: BoardTheme): PuzzleBoardView => ({
    gameState: {
      ...initialGameState,
      board: open.position.board,
      currentPlayer: open.position.turn,
      castlingRights: open.position.rights,
      enPassantTarget: open.position.enPassant,
      selectedSquare: selected,
      validMoves,
      moveHistory: [],
      redoHistory: [],
      gameStatus: open.attempt.solved ? 'checkmate' : 'active',
      orientation: open.solver === 'white' ? 'whiteBottom' : 'blackBottom',
      isInCheck: false,
      premove: null,
      premoveNotice: null,
      boardTheme,
    },
    previewMove: open.attempt.hint,
    onSquareClick,
    onPieceDrop,
    onDeselect,
  })

  return {
    solving,
    title: puzzleTitle(open, today),
    task: puzzleTask(open),
    reviewing: open.date !== today,
    difficulty: open.puzzle.difficulty,
    difficulties: PUZZLE_DIFFICULTIES,
    difficultyLabel: DIFFICULTY_LABEL,
    streakLabel: streakLabel(shownStreak),
    badge: fireBadge(shownStreak),
    feedback: open.attempt.feedback,
    hintLabel: open.attempt.hint ? hintText(open.attempt.hint) : null,
    hintDisabled: open.attempt.solved,
    archive: recentDates(today).map((day) => ({ date: day, selected: day === open.date })),
    view,
    toggleSolving: () => setSolving((current) => !current),
    chooseDifficulty: (next: PuzzleDifficulty) => replace(open.date, next),
    review: (nextDate: string) => replace(nextDate, open.puzzle.difficulty),
    showHint: () => {
      setOpen(requestHint(open))
    },
  }
}

export type DailyPuzzleModel = ReturnType<typeof useDailyPuzzle>
