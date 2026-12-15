import type { Board, CastlingRights, GameState, GameStatus, PieceColor, PieceType, PromotionPiece, Square } from '../types/chess'

export type RoomStatus = 'waiting' | 'playing' | 'white_wins' | 'black_wins' | 'draw'
export type RoomResultReason = 'checkmate' | 'stalemate' | 'draw' | 'timeout'
export type RoomSeat = 'white' | 'black'
export type RoomOutcome = 'created' | 'joined' | 'accepted' | 'duplicate' | 'timeout' | 'unchanged' | 'finished'
export type RoomErrorCode =
  | 'not_found'
  | 'bad_pin'
  | 'full'
  | 'not_seated'
  | 'not_your_turn'
  | 'illegal'
  | 'conflict'
  | 'waiting'
  | 'bad_request'
  | 'unavailable'
  | 'offline'

export interface RoomMoveView {
  from: Square
  to: Square
  notation: string
  promotion?: PromotionPiece
  piece: { type: PieceType; color: PieceColor }
  captured?: { type: PieceType; color: PieceColor }
}

export interface RoomClock {
  whiteMs: number
  blackMs: number
  turnStartedAt: number | null
}

export interface SeatRating {
  rating: number
  rd: number
}

export interface RoomView {
  code: string
  status: RoomStatus
  revision: number
  you: RoomSeat | null
  seats: { white: boolean; black: boolean }
  currentPlayer: PieceColor
  gameStatus: GameStatus
  board: Board
  castlingRights: CastlingRights
  enPassantTarget: Square | null
  halfMoveClock: number
  moves: RoomMoveView[]
  clocks: RoomClock
  resultReason: RoomResultReason | null
  whiteRating: SeatRating | null
  blackRating: SeatRating | null
}

export type RoomResponse =
  | { ok: true; outcome: 'created'; pin: string; view: RoomView }
  | { ok: true; outcome: Exclude<RoomOutcome, 'created'>; view: RoomView }
  | { ok: false; error: RoomErrorCode; view?: RoomView }

export interface RoomRecord {
  code: string
  pinHash: string
  whiteId: string | null
  blackId: string | null
  whiteAnonymous: boolean
  blackAnonymous: boolean
  ratingApplied: boolean
  status: RoomStatus
  revision: number
  resultReason: RoomResultReason | null
  lastMove: { from: Square; to: Square; promotion?: PromotionPiece } | null
  clocks: RoomClock
  game: GameState
}
