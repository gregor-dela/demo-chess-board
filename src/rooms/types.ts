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
  status: RoomStatus
  revision: number
  resultReason: RoomResultReason | null
  lastMove: { from: Square; to: Square; promotion?: PromotionPiece } | null
  clocks: RoomClock
  game: GameState
}

export type GameResult = '1-0' | '0-1' | '1/2-1/2'

export interface ArchivedMove {
  from: Square
  to: Square
  promotion?: PromotionPiece
}

export interface ArchivedGame {
  id: string
  whiteId: string
  blackId: string
  result: GameResult
  pgnText: string
  fenStart: string
  createdAt: string
  moves: ArchivedMove[]
}

export type SharedGame = Omit<ArchivedGame, 'whiteId' | 'blackId'>

export type GameFailure = { ok: false; error: 'bad_request' | 'not_found' }

export type GameListResponse = { ok: true; games: ArchivedGame[] } | GameFailure

export type GameReadResponse = { ok: true; game: SharedGame } | GameFailure
