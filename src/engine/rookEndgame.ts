import type { Board, PieceColor } from '../types/chess'
import { checkLimits, type SearchLimits } from './searchLimits'

// Reflect the attacking king into the top-left 4x4 quadrant. Each side
// to move then needs 16 * 64 * 64 bytes, shared by both rook colours.
const FILE_FLIP = 7
const RANK_FLIP = 56
const TABLE_SIZE = 16 * 64 * 64

function index(king: number, rook: number, lone: number): number {
  const flip = (king & 4 ? FILE_FLIP : 0) | (king & 32 ? RANK_FLIP : 0)
  const k = king ^ flip
  return ((k >> 3) * 4 + (k & 7)) * 4096 + (rook ^ flip) * 64 + (lone ^ flip)
}

function adjacent(a: number, b: number): boolean {
  return Math.abs((a >> 3) - (b >> 3)) <= 1 && Math.abs((a & 7) - (b & 7)) <= 1
}

function checked(king: number, rook: number, lone: number): boolean {
  const between = (king - rook) * (king - lone) < 0
  if ((rook >> 3) === (lone >> 3)) return !(between && (king >> 3) === (rook >> 3))
  if ((rook & 7) === (lone & 7)) return !(between && (king & 7) === (rook & 7))
  return false
}

function buildDistances(limits?: SearchLimits) {
  const squares = Array.from({ length: 64 }, (_, i) => i)
  const steps = squares.map(a => squares.filter(b => a !== b && adjacent(a, b)))
  const attack = new Uint8Array(TABLE_SIZE)
  const defense = new Uint8Array(TABLE_SIZE)
  const remaining = new Uint8Array(TABLE_SIZE)
  let frontier: number[] = []

  for (const king of squares) {
    if ((king & 7) >= 4 || (king >> 3) >= 4) continue // only canonical attacking kings
    for (const rook of squares) {
      checkLimits(limits)
      if (rook === king) continue
      for (const lone of squares) {
        if (lone === rook || adjacent(king, lone)) continue
        const id = index(king, rook, lone)
        for (const to of steps[lone]) {
          // A legal capture of the rook is a permanent escape.
          if (!adjacent(king, to) && (to === rook || !checked(king, rook, to))) remaining[id]++
        }
        if (!remaining[id] && checked(king, rook, lone)) {
          defense[id] = 1 // distance in plies plus one, zero means no forced mate
          frontier.push(id)
        }
      }
    }
  }

  // Work backwards from mates. An attacking position needs one winning
  // move. A defending position is lost only once every reply is won.
  for (let plies = 1; frontier.length; plies += 2) {
    const next: number[] = []
    const visit = (king: number, rook: number, lone: number) => {
      if (checked(king, rook, lone)) return // illegal before the attacking move
      const id = index(king, rook, lone)
      if (attack[id]) return
      attack[id] = plies + 1
      for (const from of steps[lone]) {
        if (from === rook || adjacent(king, from)) continue
        const parent = index(king, rook, from)
        if (--remaining[parent] === 0) {
          defense[parent] = plies + 2
          next.push(parent)
        }
      }
    }
    for (const id of frontier) {
      checkLimits(limits)
      const quadrantSquare = id >> 12
      const king = (quadrantSquare >> 2) * 8 + (quadrantSquare & 3)
      const rook = (id >> 6) & 63
      const lone = id & 63
      for (const from of steps[king]) {
        if (from !== rook && !adjacent(from, lone)) visit(from, rook, lone)
      }
      for (const step of [-8, -1, 1, 8]) {
        for (let from = rook + step; from >= 0 && from < 64 && adjacent(from, from - step); from += step) {
          if (from === king || from === lone) break
          visit(king, from, lone)
        }
      }
    }
    frontier = next
  }
  return { attack, defense }
}

let distances: ReturnType<typeof buildDistances> | undefined

/** Signed plies to mate in a non-terminal KRK position. Zero means no forced mate. */
export function rookMateDistance(board: Board, turn: PieceColor, limits?: SearchLimits): number | undefined {
  let white = -1, black = -1, rook = -1
  let attacker: PieceColor | undefined
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const piece = board[row][col]
    if (!piece) continue
    const square = row * 8 + col
    if (piece.type === 'king') {
      if (piece.color === 'white') white = square
      else black = square
    } else if (piece.type === 'rook' && rook === -1) {
      rook = square
      attacker = piece.color
    } else return undefined
  }
  if (rook < 0 || white < 0 || black < 0) return undefined
  distances ??= buildDistances(limits)
  const id = attacker === 'white' ? index(white, rook, black) : index(black, rook, white)
  const encoded = turn === attacker ? distances.attack[id] : distances.defense[id]
  if (!encoded) return 0
  return turn === attacker ? encoded - 1 : 1 - encoded
}
