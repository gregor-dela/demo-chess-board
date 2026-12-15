import type { Board, CastlingRights, PieceColor, PieceType, Square } from '../types/chess'
import { BOARD_SIZE } from './board'

export interface FenPosition {
  board: Board
  turn: PieceColor
  castlingRights: CastlingRights
  enPassantTarget: Square | null
  halfMoveClock: number
  fullMoveNumber: number
}

function emptyBoard(): Board {
  return Array.from({ length: BOARD_SIZE }, () => Array.from({ length: BOARD_SIZE }, () => null))
}

const PIECE: Record<string, { type: PieceType; color: PieceColor }> = {
  p: { type: 'pawn', color: 'black' },
  n: { type: 'knight', color: 'black' },
  b: { type: 'bishop', color: 'black' },
  r: { type: 'rook', color: 'black' },
  q: { type: 'queen', color: 'black' },
  k: { type: 'king', color: 'black' },
  P: { type: 'pawn', color: 'white' },
  N: { type: 'knight', color: 'white' },
  B: { type: 'bishop', color: 'white' },
  R: { type: 'rook', color: 'white' },
  Q: { type: 'queen', color: 'white' },
  K: { type: 'king', color: 'white' },
}

function fail(message: string): never {
  throw new Error(message)
}

function parseClock(field: string, label: string): number {
  if (!/^\d+$/.test(field)) fail(`FEN ${label} is not a whole number`)
  return Number(field)
}

/**
 * Reads a six-field FEN: placement, side, castling, en passant, halfmove clock, fullmove number.
 * The halfmove clock is the value the 50-move lesson plays from.
 */
export function loadFen(fen: string): FenPosition {
  const parts = fen.trim().split(/\s+/)
  if (parts.length !== 6) fail('FEN must have six fields')
  const [placement, side, castling, ep, halfmove, fullmove] = parts
  if (side !== 'w' && side !== 'b') fail('FEN side must be w or b')
  if (castling !== '-' && !/^[KQkq]+$/.test(castling)) fail('FEN castling field is invalid')
  if (ep !== '-' && !/^[a-h][1-8]$/.test(ep)) fail('FEN en passant field is invalid')

  const rights: CastlingRights = {
    white: { kingSide: castling.includes('K'), queenSide: castling.includes('Q') },
    black: { kingSide: castling.includes('k'), queenSide: castling.includes('q') },
  }
  const ranks = placement.split('/')
  if (ranks.length !== 8) fail('FEN placement must have eight ranks')

  const board = emptyBoard()
  for (let r = 0; r < 8; r++) {
    let c = 0
    for (const ch of ranks[r]) {
      if (ch >= '1' && ch <= '8') {
        c += Number(ch)
      } else {
        const info = PIECE[ch]
        if (!info || c > 7) fail(`FEN piece is invalid: ${ch}`)
        let hasMoved = true
        if (info.type === 'pawn') {
          hasMoved = !((info.color === 'white' && r === 6) || (info.color === 'black' && r === 1))
        } else if (info.type === 'king') {
          if (info.color === 'white' && r === 7 && c === 4 && (rights.white.kingSide || rights.white.queenSide)) hasMoved = false
          if (info.color === 'black' && r === 0 && c === 4 && (rights.black.kingSide || rights.black.queenSide)) hasMoved = false
        } else if (info.type === 'rook') {
          if (info.color === 'white' && r === 7 && c === 0 && rights.white.queenSide) hasMoved = false
          if (info.color === 'white' && r === 7 && c === 7 && rights.white.kingSide) hasMoved = false
          if (info.color === 'black' && r === 0 && c === 0 && rights.black.queenSide) hasMoved = false
          if (info.color === 'black' && r === 0 && c === 7 && rights.black.kingSide) hasMoved = false
        }
        board[r][c] = { type: info.type, color: info.color, hasMoved }
        c += 1
      }
    }
    if (c !== 8) fail('FEN rank does not fill eight squares')
  }

  const halfMoveClock = parseClock(halfmove, 'halfmove clock')
  const fullMoveNumber = parseClock(fullmove, 'fullmove number')
  if (fullMoveNumber < 1) fail('FEN fullmove number starts at 1')

  return {
    board,
    turn: side === 'b' ? 'black' : 'white',
    castlingRights: rights,
    enPassantTarget: ep === '-' ? null : (ep as Square),
    halfMoveClock,
    fullMoveNumber,
  }
}
