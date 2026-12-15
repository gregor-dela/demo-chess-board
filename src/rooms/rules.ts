import type { GameState, PieceColor, PromotionPiece, Square } from '../types/chess'
import { initialGameState } from '../hooks/gameReducer'
import { getPieceAtSquare, isValidSquare } from '../utils/board'
import { applyMoveToState, createMoveFromState, isLegalMoveForTurn, isPromotionRank } from '../hooks/moveStateHelpers'
import type { RoomErrorCode, RoomRecord, RoomResponse, RoomResultReason, RoomSeat, RoomStatus, RoomView, SeatRating } from './types'

const PROMOTIONS = new Set<PromotionPiece>(['queen', 'rook', 'bishop', 'knight'])

export interface MoveCommand {
  playerId: string
  from: Square
  to: Square
  promotion?: PromotionPiece
  expectedRevision: number
}

export function createRoomRecord(input: { code: string; pinHash: string; timeControlMs: number }): RoomRecord {
  return {
    code: input.code,
    pinHash: input.pinHash,
    whiteId: null,
    blackId: null,
    whiteAnonymous: true,
    blackAnonymous: true,
    ratingApplied: false,
    status: 'waiting',
    revision: 0,
    resultReason: null,
    lastMove: null,
    clocks: {
      whiteMs: input.timeControlMs,
      blackMs: input.timeControlMs,
      turnStartedAt: null,
    },
    game: structuredClone(initialGameState),
  }
}

export function seatOf(record: RoomRecord, playerId: string): RoomSeat | null {
  if (record.whiteId === playerId) return 'white'
  if (record.blackId === playerId) return 'black'
  return null
}

export function claimSeat(
  record: RoomRecord,
  playerId: string,
  now: number,
  meta: { anonymous: boolean } = { anonymous: true },
): { error: 'full' } | { record: RoomRecord; changed: boolean; seat: RoomSeat } {
  if (record.whiteId === playerId) return { record, changed: false, seat: 'white' }
  if (record.blackId === playerId) return { record, changed: false, seat: 'black' }
  if (record.whiteId !== null && record.blackId !== null) return { error: 'full' }
  if (record.whiteId === null) {
    return {
      record: { ...record, whiteId: playerId, whiteAnonymous: meta.anonymous },
      changed: true,
      seat: 'white',
    }
  }
  return {
    record: {
      ...record,
      blackId: playerId,
      blackAnonymous: meta.anonymous,
      status: 'playing',
      clocks: { ...record.clocks, turnStartedAt: now },
    },
    changed: true,
    seat: 'black',
  }
}

export function outcomeOf(
  game: Pick<GameState, 'gameStatus' | 'currentPlayer'>,
  timeoutSide: PieceColor | null,
): { status: RoomStatus; reason: RoomResultReason | null } {
  if (timeoutSide === 'white') return { status: 'black_wins', reason: 'timeout' }
  if (timeoutSide === 'black') return { status: 'white_wins', reason: 'timeout' }
  if (game.gameStatus === 'checkmate') {
    return game.currentPlayer === 'white'
      ? { status: 'black_wins', reason: 'checkmate' }
      : { status: 'white_wins', reason: 'checkmate' }
  }
  if (game.gameStatus === 'stalemate') return { status: 'draw', reason: 'stalemate' }
  if (game.gameStatus === 'draw') return { status: 'draw', reason: 'draw' }
  return { status: 'playing', reason: null }
}

function isTerminal(status: RoomStatus): boolean {
  return status === 'white_wins' || status === 'black_wins' || status === 'draw'
}

function bank(record: RoomRecord, side: PieceColor): number {
  return side === 'white' ? record.clocks.whiteMs : record.clocks.blackMs
}

function withTimeout(record: RoomRecord, side: PieceColor): RoomRecord {
  const outcome = outcomeOf(record.game, side)
  return {
    ...record,
    status: outcome.status,
    resultReason: outcome.reason,
    revision: record.revision + 1,
    clocks: {
      whiteMs: side === 'white' ? 0 : record.clocks.whiteMs,
      blackMs: side === 'black' ? 0 : record.clocks.blackMs,
      turnStartedAt: null,
    },
  }
}

export function settleClock(record: RoomRecord, now: number): { record: RoomRecord; changed: boolean } {
  if (record.status !== 'playing' || record.clocks.turnStartedAt === null) {
    return { record, changed: false }
  }
  const side = record.game.currentPlayer
  if (now - record.clocks.turnStartedAt < bank(record, side)) {
    return { record, changed: false }
  }
  return { record: withTimeout(record, side), changed: true }
}

function sameMove(record: RoomRecord, command: MoveCommand): boolean {
  const last = record.lastMove
  if (!last) return false
  return last.from === command.from
    && last.to === command.to
    && (last.promotion ?? null) === (command.promotion ?? null)
}

function kept(record: RoomRecord, response: RoomResponse): { record: RoomRecord; response: RoomResponse } {
  return { record, response }
}

function fail(record: RoomRecord, error: RoomErrorCode, includeView: boolean, playerId: string): { record: RoomRecord; response: RoomResponse } {
  return kept(record, includeView
    ? { ok: false, error, view: toRoomView(record, playerId) }
    : { ok: false, error })
}

function moveIsIllegal(record: RoomRecord, command: MoveCommand): boolean {
  if (!isValidSquare(command.from) || !isValidSquare(command.to)) return true
  if (command.promotion !== undefined && !PROMOTIONS.has(command.promotion)) return true
  const piece = getPieceAtSquare(record.game.board, command.from)
  if (!piece || piece.color !== record.game.currentPlayer) return true
  const promotes = piece.type === 'pawn' && isPromotionRank(command.to, piece.color)
  if (promotes !== (command.promotion !== undefined)) return true
  return !isLegalMoveForTurn(record.game, {
    from: command.from,
    to: command.to,
    promotion: command.promotion,
  })
}

export function submitMove(
  record: RoomRecord,
  command: MoveCommand,
  now: number,
): { record: RoomRecord; response: RoomResponse } {
  if (isTerminal(record.status)) {
    return kept(record, { ok: true, outcome: 'finished', view: toRoomView(record, command.playerId) })
  }
  if (command.expectedRevision === record.revision - 1 && sameMove(record, command)) {
    return kept(record, { ok: true, outcome: 'duplicate', view: toRoomView(record, command.playerId) })
  }
  const settled = settleClock(record, now)
  if (settled.changed) {
    return {
      record: settled.record,
      response: { ok: true, outcome: 'timeout', view: toRoomView(settled.record, command.playerId) },
    }
  }
  if (command.expectedRevision !== record.revision) {
    return fail(record, 'conflict', true, command.playerId)
  }
  if (record.status !== 'playing') {
    return fail(record, 'waiting', true, command.playerId)
  }
  const seat = seatOf(record, command.playerId)
  if (!seat) return fail(record, 'not_seated', false, command.playerId)
  if (seat !== record.game.currentPlayer) return fail(record, 'not_your_turn', true, command.playerId)
  if (moveIsIllegal(record, command)) return fail(record, 'illegal', true, command.playerId)

  const played = createMoveFromState(record.game, command.from, command.to, command.promotion, new Date(now))
  if (!played) return fail(record, 'illegal', true, command.playerId)
  const nextGame = applyMoveToState(record.game, played)
  if (nextGame.moveHistory.length === record.game.moveHistory.length) {
    return fail(record, 'illegal', true, command.playerId)
  }

  const side = record.game.currentPlayer
  const started = record.clocks.turnStartedAt ?? now
  const elapsed = now - started
  const outcome = outcomeOf(nextGame, null)
  const ended = outcome.status !== 'playing'
  const next: RoomRecord = {
    ...record,
    game: nextGame,
    revision: record.revision + 1,
    status: outcome.status,
    resultReason: outcome.reason,
    lastMove: {
      from: command.from,
      to: command.to,
      ...(command.promotion ? { promotion: command.promotion } : {}),
    },
    clocks: {
      whiteMs: side === 'white' ? record.clocks.whiteMs - elapsed : record.clocks.whiteMs,
      blackMs: side === 'black' ? record.clocks.blackMs - elapsed : record.clocks.blackMs,
      turnStartedAt: ended ? null : now,
    },
  }
  return {
    record: next,
    response: { ok: true, outcome: 'accepted', view: toRoomView(next, command.playerId) },
  }
}

export function toRoomView(
  record: RoomRecord,
  playerId: string | null,
  ratings: { white: SeatRating | null; black: SeatRating | null } = { white: null, black: null },
): RoomView {
  return {
    code: record.code,
    status: record.status,
    revision: record.revision,
    you: playerId ? seatOf(record, playerId) : null,
    seats: { white: record.whiteId !== null, black: record.blackId !== null },
    currentPlayer: record.game.currentPlayer,
    gameStatus: record.game.gameStatus,
    board: structuredClone(record.game.board),
    castlingRights: structuredClone(record.game.castlingRights),
    enPassantTarget: record.game.enPassantTarget,
    halfMoveClock: record.game.halfMoveClock,
    moves: record.game.moveHistory.map((move) => ({
      from: move.from,
      to: move.to,
      notation: move.notation,
      ...(move.promotion === 'queen' || move.promotion === 'rook' || move.promotion === 'bishop' || move.promotion === 'knight'
        ? { promotion: move.promotion }
        : {}),
      piece: { type: move.piece.type, color: move.piece.color },
      ...(move.captured ? { captured: { type: move.captured.type, color: move.captured.color } } : {}),
    })),
    clocks: { ...record.clocks },
    resultReason: record.resultReason,
    whiteRating: ratings.white,
    blackRating: ratings.black,
  }
}
