import { describe, expect, it } from 'vitest'
import { applyEngineMove } from '../chessUtils'
import { getPieceAtSquare } from '../board'
import { getValidMoves, isCheckmate } from '../moveValidation'
import {
  loadOrCreatePlayer,
  renamePlayer,
  savePlayer,
  type PlayerStorage,
} from '../playerIdentity'
import {
  activeStreak,
  creditStreak,
  fireBadge,
  hintText,
  loadStreak,
  openPuzzle,
  playMove,
  puzzleForDate,
  puzzleIndex,
  puzzleTask,
  puzzleTitle,
  recentDates,
  requestHint,
  storeStreak,
  type OpenPuzzle,
  type PuzzleMove,
} from '../dailyPuzzle'
import type { PieceColor, Square } from '../../types/chess'

const ID = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'

function memoryStorage(initial: Record<string, string> = {}): PlayerStorage {
  const items = new Map(Object.entries(initial))
  return {
    getItem(key) {
      return items.has(key) ? items.get(key)! : null
    },
    setItem(key, value) {
      items.set(key, value)
    },
    removeItem(key) {
      items.delete(key)
    },
  }
}

function sameMove(a: PuzzleMove, b: PuzzleMove): boolean {
  return a.from === b.from && a.to === b.to
}

function squares(): Square[] {
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
  const out: Square[] = []
  for (const file of files) {
    for (const rank of ['1', '2', '3', '4', '5', '6', '7', '8']) out.push(`${file}${rank}` as Square)
  }
  return out
}

function legalMoves(open: OpenPuzzle): PuzzleMove[] {
  const { board, turn, rights, enPassant } = open.position
  const moves: PuzzleMove[] = []
  for (const from of squares()) {
    const piece = getPieceAtSquare(board, from)
    if (!piece || piece.color !== turn) continue
    for (const to of getValidMoves(board, from, turn, rights, enPassant)) moves.push({ from, to })
  }
  return moves
}

function matingMoves(open: OpenPuzzle): PuzzleMove[] {
  return legalMoves(open).filter((move) => {
    const applied = applyEngineMove(
      open.position.board,
      move.from,
      move.to,
      open.position.rights,
      open.position.enPassant,
      { applyPromotion: true, promotionPiece: 'queen' }
    )
    if (!applied) return false
    const defender: PieceColor = open.position.turn === 'white' ? 'black' : 'white'
    return isCheckmate(applied.board, defender, applied.nextRights, applied.nextEnPassant)
  })
}

function placement(open: OpenPuzzle): string {
  return open.position.board
    .map((row) => row.map((piece) => (piece ? `${piece.color[0]}${piece.type[0]}` : '.')).join(''))
    .join('/')
}

function fenTurn(fen: string): PieceColor {
  return fen.split(/\s+/)[1] === 'b' ? 'black' : 'white'
}

function movesFrom(openPosition: OpenPuzzle['position'], color: PieceColor): PuzzleMove[] {
  const moves: PuzzleMove[] = []
  for (const from of squares()) {
    const piece = getPieceAtSquare(openPosition.board, from)
    if (!piece || piece.color !== color) continue
    for (const to of getValidMoves(openPosition.board, from, color, openPosition.rights, openPosition.enPassant)) {
      moves.push({ from, to })
    }
  }
  return moves
}

function afterMove(position: OpenPuzzle['position'], move: PuzzleMove): OpenPuzzle['position'] | null {
  const applied = applyEngineMove(position.board, move.from, move.to, position.rights, position.enPassant, {
    applyPromotion: true,
    promotionPiece: 'queen',
  })
  if (!applied) return null
  return {
    board: applied.board,
    turn: position.turn === 'white' ? 'black' : 'white',
    rights: applied.nextRights,
    enPassant: applied.nextEnPassant,
  }
}

function canForce(position: OpenPuzzle['position'], solver: PieceColor, n: number): boolean {
  if (position.turn !== solver) return false
  const defender: PieceColor = solver === 'white' ? 'black' : 'white'
  const moves = movesFrom(position, solver)
  if (n === 1) {
    return moves.some((move) => {
      const next = afterMove(position, move)
      return !!next && isCheckmate(next.board, defender, next.rights, next.enPassant)
    })
  }
  return moves.some((move) => {
    const next = afterMove(position, move)
    if (!next || isCheckmate(next.board, defender, next.rights, next.enPassant)) return false
    const replies = movesFrom(next, defender)
    return replies.length > 0 && replies.every((reply) => {
      const later = afterMove(next, reply)
      return !!later && canForce(later, solver, n - 1)
    })
  })
}

function exactMateLength(position: OpenPuzzle['position'], solver: PieceColor, n: number): boolean {
  if (n > 1 && canForce(position, solver, n - 1)) return false
  return canForce(position, solver, n)
}

function storedLineForces(open: OpenPuzzle): boolean {
  let position = open.position
  let remaining = open.puzzle.mateIn
  const defender: PieceColor = open.solver === 'white' ? 'black' : 'white'
  for (let index = 0; index < open.puzzle.line.length; index += 2) {
    const next = afterMove(position, open.puzzle.line[index])
    if (!next) return false
    if (remaining === 1) return isCheckmate(next.board, defender, next.rights, next.enPassant)
    const replies = movesFrom(next, defender)
    const forced = replies.length > 0 && replies.every((reply) => {
      const later = afterMove(next, reply)
      return !!later && canForce(later, open.solver, remaining - 1)
    })
    if (!forced) return false
    const followed = afterMove(next, open.puzzle.line[index + 1])
    if (!followed) return false
    position = followed
    remaining -= 1
  }
  return false
}

describe('daily puzzle', () => {
  it('picks one puzzle from the UTC date, with 2026-09-23 as puzzle 265', () => {
    expect(puzzleIndex('2026-01-01')).toBe(0)
    expect(puzzleIndex('2026-09-23')).toBe(265)
    expect(puzzleForDate('2026-09-23', 'easy')).toEqual(puzzleForDate('2026-09-23', 'easy'))
    expect(puzzleForDate('2026-01-01', 'easy').id).not.toBe(puzzleForDate('2026-01-02', 'easy').id)
    expect(puzzleForDate('2026-01-01', 'easy').mateIn).toBe(1)
    expect(puzzleForDate('2026-01-01', 'medium').mateIn).toBe(2)
    expect(puzzleForDate('2026-01-01', 'hard').mateIn).toBe(3)
  })

  it('plays the opponent setup move before the solver is asked to move', () => {
    const open = openPuzzle('2026-01-01', 'easy')

    expect(open.position.turn).not.toBe(fenTurn(open.puzzle.fen))
    expect(open.position.turn).toBe(open.solver)
    expect(puzzleTitle(open, '2026-01-01')).toBe("Today's puzzle")
    expect(puzzleTask(open)).toBe('Mate in 1 for White')
    expect(puzzleTitle(openPuzzle('2026-09-22', 'easy'), '2026-09-23')).toBe('Puzzle for 2026-09-22')
  })

  it('accepts the hinted line and another mating finish, and rejects a move that does not mate', () => {
    const open = openPuzzle('2026-01-01', 'easy')
    const hinted = requestHint(open)
    const hint = hinted.attempt.hint
    expect(hint).not.toBeNull()
    expect(hintText(hint!)).toBe(`Move from ${hint!.from} to ${hint!.to}`)
    expect(requestHint(hinted).attempt.hint).toEqual(hint)
    expect(placement(hinted)).toBe(placement(open))

    const won = playMove(open, hint!)
    expect(won.attempt.solved).toBe(true)
    expect(won.attempt.feedback).toBe('win')

    const mates = matingMoves(open)
    const alternate = mates.find((move) => !sameMove(move, hint!))
    expect(alternate).toBeDefined()
    const alternateWin = playMove(open, alternate!)
    expect(alternateWin.attempt.feedback).toBe('win')

    const wrong = legalMoves(open).find((move) => !matingMoves(open).some((mate) => sameMove(mate, move)))
    expect(wrong).toBeDefined()
    const missed = playMove(open, wrong!)
    expect(missed.attempt.feedback).toBe('try-again')
    expect(missed.attempt.solved).toBe(false)
    expect(placement(missed)).toBe(placement(open))
  })

  it('rejects a wrong key move without changing the position', () => {
    const open = openPuzzle('2026-01-01', 'medium')
    const hint = requestHint(open).attempt.hint
    const wrong = legalMoves(open).find((move) => hint && !sameMove(move, hint))
    expect(wrong).toBeDefined()

    const missed = playMove(open, wrong!)

    expect(missed.attempt.feedback).toBe('try-again')
    expect(missed.attempt.solved).toBe(false)
    expect(placement(missed)).toBe(placement(open))

    const won = playMove(playMove(open, hint!), requestHint(playMove(open, hint!)).attempt.hint!)
    const replay = playMove(won, hint!)
    expect(replay.attempt.solved).toBe(true)
    expect(replay.attempt.feedback).toBe('win')
    expect(requestHint(replay).attempt.hint).toBeNull()
  })

  it('checks a medium and a hard line through to mate', () => {
    for (const difficulty of ['medium', 'hard'] as const) {
      let open = openPuzzle('2026-01-01', difficulty)
      expect(open.puzzle.mateIn).toBe(difficulty === 'medium' ? 2 : 3)
      for (let ply = 0; ply < 4 && !open.attempt.solved; ply++) {
        const hint = requestHint(open).attempt.hint
        expect(hint).not.toBeNull()
        open = playMove(open, hint!)
        expect(open.attempt.feedback).not.toBe('try-again')
        if (!open.attempt.solved) expect(open.position.turn).toBe(open.solver)
      }
      expect(open.attempt.feedback).toBe('win')
    }
  })

  it('lists only forced mates of the stated length', () => {
    const seen = new Map<string, OpenPuzzle>()
    for (let day = 0; day < 4; day++) {
      const date = `2026-01-0${day + 1}`
      for (const difficulty of ['easy', 'medium', 'hard'] as const) {
        const open = openPuzzle(date, difficulty)
        seen.set(open.puzzle.id, open)
      }
    }
    expect(seen.size).toBe(6)
    for (const open of seen.values()) {
      expect(exactMateLength(open.position, open.solver, open.puzzle.mateIn)).toBe(true)
      expect(storedLineForces(open)).toBe(true)
    }
  })

  it('gives one streak credit per solved UTC day and a badge from day 7', () => {
    let streak = { streak: 0, lastSolvedDate: null as string | null }
    streak = creditStreak(streak, '2026-01-31')
    expect(streak).toEqual({ streak: 1, lastSolvedDate: '2026-01-31' })
    streak = creditStreak(streak, '2026-01-31')
    expect(streak.streak).toBe(1)
    streak = creditStreak(streak, '2026-02-01')
    expect(streak).toEqual({ streak: 2, lastSolvedDate: '2026-02-01' })
    streak = creditStreak(streak, '2026-02-03')
    expect(streak).toEqual({ streak: 1, lastSolvedDate: '2026-02-03' })

    let run = { streak: 0, lastSolvedDate: null as string | null }
    for (let day = 1; day <= 7; day++) {
      const date = `2026-03-${String(day).padStart(2, '0')}`
      run = creditStreak(run, date)
    }
    expect(run.streak).toBe(7)
    expect(fireBadge(6)).toBeNull()
    expect(fireBadge(7)).toBe('7-day streak')
    expect(activeStreak({ streak: 7, lastSolvedDate: '2026-09-07' }, '2026-09-09')).toBe(0)
    expect(fireBadge(activeStreak({ streak: 7, lastSolvedDate: '2026-09-07' }, '2026-09-09'))).toBeNull()
    expect(activeStreak({ streak: 7, lastSolvedDate: '2026-09-08' }, '2026-09-09')).toBe(7)
    expect(activeStreak({ streak: 7, lastSolvedDate: '2026-09-09' }, '2026-09-09')).toBe(7)
    expect(recentDates('2026-09-23')).toEqual([
      '2026-09-23',
      '2026-09-22',
      '2026-09-21',
      '2026-09-20',
      '2026-09-19',
      '2026-09-18',
      '2026-09-17',
    ])
  })

  it('stores the streak on the guest session and keeps it when the name is saved from a stale copy', () => {
    const storage = memoryStorage()
    const created = loadOrCreatePlayer(storage, () => ID)
    storeStreak(storage, { streak: 4, lastSolvedDate: '2026-09-22' })

    expect(loadStreak(storage)).toEqual({ streak: 4, lastSolvedDate: '2026-09-22' })

    const renamed = renamePlayer(loadOrCreatePlayer(storage, () => {
      throw new Error('createId should not run')
    }), 'Bea')
    savePlayer(storage, renamed!)

    const again = loadOrCreatePlayer(storage, () => {
      throw new Error('createId should not run')
    })
    expect(again.displayName).toBe('Bea')
    expect(again.id).toBe(ID)
    expect(again.dailyPuzzle).toEqual({ streak: 4, lastSolvedDate: '2026-09-22' })

    savePlayer(storage, {
      ...created,
      displayName: 'Bea',
      dailyPuzzle: { streak: 2, lastSolvedDate: '2026-09-20' },
    })
    expect(loadStreak(storage)).toEqual({ streak: 2, lastSolvedDate: '2026-09-20' })
  })
})
