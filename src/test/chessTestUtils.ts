import { BOARD_SIZE, getCoordinatesFromSquare } from '../utils/board'
import { loadFen, type FenPosition } from '../utils/fen'
import { computeGameStatus, isKingInCheck } from '../utils/moveValidation'
import { initialGameState, seedPositionCounts } from '../hooks/gameReducer'
import type { Board, CastlingRights, ChessPiece, GameState, PieceColor, Square } from '../types/chess'

export type { FenPosition }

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

export const KIWIPETE_FEN = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'

export function parseFen(fen: string): FenPosition {
  return loadFen(fen)
}
