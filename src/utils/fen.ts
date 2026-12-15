import { Board, CastlingRights, ChessPiece, PieceColor, PieceType, Square } from '../types/chess'
import { BOARD_SIZE, isValidSquare } from './board'

export interface FenPosition {
  board: Board
  turn: PieceColor
  rights: CastlingRights
  enPassant: Square | null
  halfMoveClock: number
  fullMoveNumber: number
}

export const STANDARD_INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const FEN_PIECE_MAP: Record<string, { type: PieceType; color: PieceColor }> = {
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

const PIECE_LETTER: Record<PieceType, string> = {
  pawn: 'p',
  knight: 'n',
  bishop: 'b',
  rook: 'r',
  queen: 'q',
  king: 'k',
}

const emptyBoard = (): Board =>
  Array.from({ length: BOARD_SIZE }, () => Array.from({ length: BOARD_SIZE }, () => null))

const hasPieceMoved = (
  info: { type: PieceType; color: PieceColor },
  row: number,
  col: number,
  rights: CastlingRights
): boolean => {
  if (info.type === 'pawn') {
    return !((info.color === 'white' && row === 6) || (info.color === 'black' && row === 1))
  }
  if (info.type === 'king') {
    if (info.color === 'white' && row === 7 && col === 4 && (rights.white.kingSide || rights.white.queenSide)) return false
    if (info.color === 'black' && row === 0 && col === 4 && (rights.black.kingSide || rights.black.queenSide)) return false
    return true
  }
  if (info.type === 'rook') {
    if (info.color === 'white' && row === 7 && col === 0 && rights.white.queenSide) return false
    if (info.color === 'white' && row === 7 && col === 7 && rights.white.kingSide) return false
    if (info.color === 'black' && row === 0 && col === 0 && rights.black.queenSide) return false
    if (info.color === 'black' && row === 0 && col === 7 && rights.black.kingSide) return false
  }
  return true
}

const readClock = (value: string | undefined, fallback: number, label: 'halfmove' | 'fullmove', minimum: number): number => {
  if (value === undefined) return fallback
  if (!/^\d+$/.test(value)) throw new Error(`FEN ${label} is not a number`)
  const parsed = Number(value)
  if (parsed < minimum) throw new Error(`FEN ${label} is out of range`)
  return parsed
}

/**
 * Prebere vseh šest polj FEN: postavitev, stran na potezi, rokado, en passant,
 * števec polpotez in številko poteze. Manjkajoči števec in številka sta 0 in 1.
 */
export const loadFen = (fen: string): FenPosition => {
  const parts = fen.trim().split(/\s+/)
  if (parts.length < 4 || parts.length > 6) {
    throw new Error('FEN must have 4 to 6 fields')
  }
  const [placement, active, castling, ep, halfRaw, fullRaw] = parts
  if (active !== 'w' && active !== 'b') throw new Error('FEN active color must be w or b')
  if (ep !== '-' && !isValidSquare(ep as Square)) throw new Error('FEN en passant square is invalid')

  const rights: CastlingRights = {
    white: { kingSide: castling.includes('K'), queenSide: castling.includes('Q') },
    black: { kingSide: castling.includes('k'), queenSide: castling.includes('q') },
  }
  const ranks = placement.split('/')
  if (ranks.length !== BOARD_SIZE) throw new Error('FEN must have 8 ranks')

  const board = emptyBoard()
  for (let row = 0; row < BOARD_SIZE; row++) {
    let col = 0
    for (const ch of ranks[row]) {
      if (ch >= '0' && ch <= '9') {
        if (ch < '1' || ch > '8') throw new Error('FEN rank overflows a file')
        col += Number(ch)
        if (col > BOARD_SIZE) throw new Error('FEN rank overflows a file')
        continue
      }
      const info = FEN_PIECE_MAP[ch]
      if (!info) throw new Error(`FEN piece is unknown: ${ch}`)
      if (col >= BOARD_SIZE) throw new Error('FEN rank overflows a file')
      const piece: ChessPiece = {
        type: info.type,
        color: info.color,
        hasMoved: hasPieceMoved(info, row, col, rights),
      }
      board[row][col] = piece
      col++
    }
    if (col !== BOARD_SIZE) throw new Error('FEN rank does not fill a file')
  }

  return {
    board,
    turn: active === 'b' ? 'black' : 'white',
    rights,
    enPassant: ep === '-' ? null : (ep as Square),
    halfMoveClock: readClock(halfRaw, 0, 'halfmove', 0),
    fullMoveNumber: readClock(fullRaw, 1, 'fullmove', 1),
  }
}

export const formatFen = (position: FenPosition): string => {
  const ranks: string[] = []
  for (let row = 0; row < BOARD_SIZE; row++) {
    let empty = 0
    let rank = ''
    for (let col = 0; col < BOARD_SIZE; col++) {
      const piece = position.board[row][col]
      if (!piece) {
        empty++
        continue
      }
      if (empty > 0) {
        rank += String(empty)
        empty = 0
      }
      const letter = PIECE_LETTER[piece.type]
      rank += piece.color === 'white' ? letter.toUpperCase() : letter
    }
    if (empty > 0) rank += String(empty)
    ranks.push(rank)
  }

  let castling = ''
  if (position.rights.white.kingSide) castling += 'K'
  if (position.rights.white.queenSide) castling += 'Q'
  if (position.rights.black.kingSide) castling += 'k'
  if (position.rights.black.queenSide) castling += 'q'
  if (castling === '') castling = '-'

  const turn = position.turn === 'black' ? 'b' : 'w'
  const ep = position.enPassant ?? '-'
  return `${ranks.join('/')} ${turn} ${castling} ${ep} ${position.halfMoveClock} ${position.fullMoveNumber}`
}
