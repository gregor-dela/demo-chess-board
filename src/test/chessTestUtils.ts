import { BOARD_SIZE, getCoordinatesFromSquare } from '../utils/board'
import { computeGameStatus, isKingInCheck } from '../utils/moveValidation'
import { initialGameState, seedPositionCounts } from '../hooks/gameReducer'
import type { Board, CastlingRights, ChessPiece, GameState, PieceColor, PieceType, Square } from '../types/chess'

export const NO_CASTLING_RIGHTS: CastlingRights = {
  white: { kingSide: false, queenSide: false },
  black: { kingSide: false, queenSide: false },
}

export function createEmptyBoard(): Board {
  return Array.from({ length: BOARD_SIZE }, () => Array.from({ length: BOARD_SIZE }, () => null))
}

export function baseGameState(overrides: Partial<GameState> = {}): GameState {
  return {
    ...initialGameState,
    board: createEmptyBoard(),
    currentPlayer: 'white',
    moveHistory: [],
    redoHistory: [],
    redoGroups: [],
    gameStatus: 'active',
    selectedSquare: null,
    validMoves: [],
    isInCheck: false,
    castlingRights: {
      white: { kingSide: true, queenSide: true },
      black: { kingSide: true, queenSide: true }
    },
    enPassantTarget: null,
    orientation: 'whiteBottom',
    boardTheme: 'classic',
    premove: null,
    premoveNotice: null,
    ...overrides,
  }
}

export function position(
  pieces: Partial<Record<Square, ChessPiece>>,
  turn: PieceColor = 'white',
  clock = 0
): GameState {
  const board = createEmptyBoard()
  for (const [sq, piece] of Object.entries(pieces) as Array<[Square, ChessPiece | undefined]>) {
    if (piece) {
      setPiece(board, sq, piece)
    }
  }
  const isInCheck = isKingInCheck(board, turn)
  const baseStatus = computeGameStatus(board, turn, NO_CASTLING_RIGHTS, null)
  const gameStatus = baseStatus === 'checkmate' || baseStatus === 'stalemate'
    ? baseStatus
    : clock >= 100
      ? 'draw'
      : baseStatus

  return seedPositionCounts({
    ...initialGameState,
    board,
    currentPlayer: turn,
    moveHistory: [],
    redoHistory: [],
    redoGroups: [],
    gameStatus,
    selectedSquare: null,
    validMoves: [],
    isInCheck,
    castlingRights: {
      white: { kingSide: false, queenSide: false },
      black: { kingSide: false, queenSide: false },
    },
    enPassantTarget: null,
    pendingPromotion: null,
    halfMoveClock: clock,
    positionCounts: {},
    premove: null,
    premoveNotice: null,
  })
}

export function coordsFromSquare(square: Square): [number, number] {
  return getCoordinatesFromSquare(square)
}

export function setPiece(board: Board, square: Square, piece: ChessPiece | null): void {
  const [r, c] = getCoordinatesFromSquare(square)
  board[r][c] = piece
}

export function getPiece(board: Board, square: Square): ChessPiece | null {
  const [r, c] = getCoordinatesFromSquare(square)
  return board[r][c]
}

export interface FenPosition {
  board: Board
  turn: PieceColor
  rights: CastlingRights
  enPassant: Square | null
}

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

export const KIWIPETE_FEN = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'

export function parseFen(fen: string): FenPosition {
  const parts = fen.trim().split(/\s+/)
  const [placement, active, castling, ep] = parts
  const rights: CastlingRights = {
    white: { kingSide: castling.includes('K'), queenSide: castling.includes('Q') },
    black: { kingSide: castling.includes('k'), queenSide: castling.includes('q') },
  }
  const board = createEmptyBoard()
  const ranks = placement.split('/')
  for (let r = 0; r < 8; r++) {
    let c = 0
    for (const ch of ranks[r]) {
      if (ch >= '1' && ch <= '8') {
        c += Number(ch)
      } else {
        const info = FEN_PIECE_MAP[ch]
        if (!info) throw new Error(`Unknown FEN char: ${ch}`)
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
        c++
      }
    }
  }
  return {
    board,
    turn: active === 'b' ? 'black' : 'white',
    rights,
    enPassant: ep && ep !== '-' ? (ep as Square) : null,
  }
}
