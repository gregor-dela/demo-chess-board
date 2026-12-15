import { computeBestMove, moveTimeWithinCap } from '../engine/ai'
import { initialGameState } from '../hooks/gameReducer'
import { applyMoveToState, createMoveFromState, isLegalMoveForTurn, isPromotionRank } from '../hooks/moveStateHelpers'
import type { EngineMove, GameState, PieceColor, PromotionPiece, Square } from '../types/chess'
import { getPieceAtSquare } from '../utils/board'
import { isInsufficientMaterial } from '../utils/moveValidation'
import {
  connectLichess,
  isLichessToken,
  isWireStatus,
  type LichessEvent,
  type LichessFetch,
  type LichessToken,
  type LichessWire,
} from './wire'

export type { LichessFetch }

const botBrand = Symbol('BotId')
type BotId = string & { readonly [botBrand]: 'BotId' }

const TRANSPORT_RESERVE_MS = 200
const SAFETY_MS = 100
const RECONNECT_WAIT_MS = 500
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const FILES = 'abcdefgh'
const RANKS = '12345678'

export type MissingEnv = 'LICHESS_TOKEN' | 'LICHESS_BOT_ID'

export type BotReport =
  | { reason: 'config'; missing: MissingEnv[] }
  | { reason: 'unauthorized' }
  | { reason: 'aborted' }
  | { reason: 'finished' | 'sync' | 'no-move'; gameId: string; moves: string[]; lateMoves: number }

export interface BotInput {
  env: Record<string, string | undefined>
  fetch: LichessFetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  signal?: AbortSignal
  log?: (line: string) => void
  baseUrl?: string
  playMove?: (state: GameState, thinkMs: number) => Promise<EngineMove | null>
}

interface Seat {
  gameId: string
  color: PieceColor
}

interface Loop {
  color: PieceColor
  answered: string | null
  moves: string[]
  lateMoves: number
  transportMs: number
}

type GameStop = Extract<BotReport, { gameId: string }>

export async function runLichessBot(input: BotInput): Promise<BotReport> {
  const account = readAccount(input.env)
  if (!account.ok) return { reason: 'config', missing: account.missing }
  const now = input.now ?? Date.now
  const sleep = input.sleep ?? delay
  const log = input.log ?? (() => {})
  const wire = connectLichess({
    token: account.token,
    fetch: input.fetch,
    now,
    baseUrl: normalizeBase(input.baseUrl ?? input.env.LICHESS_BASE_URL),
  })
  const playMove = input.playMove ?? ((state: GameState, thinkMs: number) => enginePlay(state, thinkMs, signal))
  const signal = input.signal

  const seat = await waitForGame(wire, account.botId, sleep, log, signal)
  if (!('gameId' in seat)) return seat
  return playGame(wire, account.botId, seat, playMove, now, sleep, log, signal)
}

function readAccount(env: Record<string, string | undefined>):
  | { ok: true; token: LichessToken; botId: BotId }
  | { ok: false; missing: MissingEnv[] } {
  const token = env.LICHESS_TOKEN?.trim() ?? ''
  const botId = env.LICHESS_BOT_ID?.trim().toLowerCase() ?? ''
  const missing: MissingEnv[] = []
  if (!isLichessToken(token)) missing.push('LICHESS_TOKEN')
  if (!isBotId(botId)) missing.push('LICHESS_BOT_ID')
  if (missing.length > 0 || !isLichessToken(token) || !isBotId(botId)) return { ok: false, missing }
  return { ok: true, token, botId }
}

function isBotId(value: string): value is BotId {
  return value.length > 0 && !/\s/.test(value)
}

function normalizeBase(value: string | undefined): string {
  const trimmed = value?.trim() || 'https://lichess.org'
  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed
}

async function waitForGame(
  wire: LichessWire,
  botId: BotId,
  sleep: (ms: number) => Promise<void>,
  log: (line: string) => void,
  signal: AbortSignal | undefined,
): Promise<Seat | { reason: 'unauthorized' } | { reason: 'aborted' }> {
  let accepted: string | null = null
  while (!signal?.aborted) {
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    signal?.addEventListener('abort', onAbort)
    let seat: Seat | null = null
    let stop: { reason: 'unauthorized' } | null = null
    try {
      for await (const event of wire.events(controller.signal)) {
        if (signal?.aborted) return { reason: 'aborted' }
        if (event.type === 'challenge') {
          const decision = challengeDecision(event, botId, accepted !== null)
          if (decision === 'ignore') continue
          if (decision === 'accept') {
            try {
              await wire.accept(event.id)
              accepted = event.id
            } catch (error) {
              if (isUnauthorized(error)) stop = { reason: 'unauthorized' }
            }
          } else {
            try {
              await wire.decline(event.id, decision)
            } catch (error) {
              if (isUnauthorized(error)) stop = { reason: 'unauthorized' }
            }
          }
          if (stop) break
          continue
        }
        if (event.type === 'game' && isPlayableSpeed(event.speed) && event.variant === 'standard') {
          seat = { gameId: event.gameId, color: event.color }
          break
        }
      }
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) return { reason: 'aborted' }
      if (isUnauthorized(error)) return { reason: 'unauthorized' }
      log('event stream dropped; reconnecting')
    } finally {
      signal?.removeEventListener('abort', onAbort)
      controller.abort()
    }
    if (stop) {
      log('Lichess rejected the token.')
      return stop
    }
    if (seat) return seat
    if (signal?.aborted) return { reason: 'aborted' }
    await sleep(RECONNECT_WAIT_MS)
  }
  return { reason: 'aborted' }
}

function challengeDecision(
  event: Extract<LichessEvent, { type: 'challenge' }>,
  botId: BotId,
  alreadyAccepted: boolean,
): 'ignore' | 'accept' | 'timeControl' | 'variant' | 'later' {
  if (event.destId !== null && !sameAccount(event.destId, botId)) return 'ignore'
  if (event.challengerId.length > 0 && sameAccount(event.challengerId, botId)) return 'ignore'
  if (alreadyAccepted) return 'later'
  if (event.variant !== 'standard') return 'variant'
  if (!isPlayableSpeed(event.speed)) return 'timeControl'
  return 'accept'
}

function isPlayableSpeed(speed: string): boolean {
  return speed === 'rapid' || speed === 'classical'
}

function sameAccount(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase()
}

async function playGame(
  wire: LichessWire,
  botId: BotId,
  seat: Seat,
  playMove: (state: GameState, thinkMs: number) => Promise<EngineMove | null>,
  now: () => number,
  sleep: (ms: number) => Promise<void>,
  log: (line: string) => void,
  signal: AbortSignal | undefined,
): Promise<BotReport> {
  const loop: Loop = {
    color: seat.color,
    answered: null,
    moves: [],
    lateMoves: 0,
    transportMs: TRANSPORT_RESERVE_MS,
  }
  log(`playing ${seat.gameId} as ${seat.color}`)
  while (!signal?.aborted) {
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    signal?.addEventListener('abort', onAbort)
    let stop: GameStop | { reason: 'unauthorized' } | { reason: 'aborted' } | null = null
    try {
      for await (const event of wire.game(seat.gameId, controller.signal)) {
        if (event.type !== 'position') continue
        stop = await onPosition(wire, botId, seat.gameId, event, loop, playMove, now, log, signal)
        if (stop) break
      }
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) return { reason: 'aborted' }
      if (isUnauthorized(error)) return { reason: 'unauthorized' }
      if (isWireStatus(error) && error.status === 404) {
        return { reason: 'finished', gameId: seat.gameId, moves: loop.moves, lateMoves: loop.lateMoves }
      }
      log('game stream dropped; reconnecting')
    } finally {
      signal?.removeEventListener('abort', onAbort)
      controller.abort()
    }
    if (stop) {
      if (stop.reason === 'unauthorized') log('Lichess rejected the token.')
      return stop
    }
    if (signal?.aborted) return { reason: 'aborted' }
    await sleep(RECONNECT_WAIT_MS)
  }
  return { reason: 'aborted' }
}

async function onPosition(
  wire: LichessWire,
  botId: BotId,
  gameId: string,
  event: Extract<LichessEvent, { type: 'position' }>,
  loop: Loop,
  playMove: (state: GameState, thinkMs: number) => Promise<EngineMove | null>,
  now: () => number,
  log: (line: string) => void,
  signal: AbortSignal | undefined,
): Promise<GameStop | { reason: 'unauthorized' } | { reason: 'aborted' } | null> {
  if (event.initialFen !== null && event.initialFen !== 'startpos' && event.initialFen !== START_FEN) {
    log(`out of sync at ${gameId}`)
    return { reason: 'sync', gameId, moves: loop.moves, lateMoves: loop.lateMoves }
  }
  const seated = seatColor(event, botId)
  if (event.whiteId !== null || event.blackId !== null) {
    if (seated === null) {
      log(`out of sync at ${gameId}`)
      return { reason: 'sync', gameId, moves: loop.moves, lateMoves: loop.lateMoves }
    }
    loop.color = seated
  }

  const replay = replayMoves(event.moves)
  if (!replay.ok) {
    log(`out of sync at ${replay.uci}`)
    return { reason: 'sync', gameId, moves: loop.moves, lateMoves: loop.lateMoves }
  }
  const state = replay.state
  if (!isOngoing(event.status) || isAutomaticEnd(state)) {
    return { reason: 'finished', gameId, moves: loop.moves, lateMoves: loop.lateMoves }
  }
  if (state.currentPlayer !== loop.color || loop.answered === event.moves) return null
  if (signal?.aborted) return { reason: 'aborted' }

  const receivedAt = now()
  const remaining = loop.color === 'white' ? event.wtime : event.btime
  const thinkMs = Math.max(0, remaining - loop.transportMs - SAFETY_MS)
  let move: EngineMove | null
  try {
    move = await playMove(state, thinkMs)
  } catch {
    return { reason: 'no-move', gameId, moves: loop.moves, lateMoves: loop.lateMoves }
  }
  if (signal?.aborted) return { reason: 'aborted' }
  if (!move) return { reason: 'no-move', gameId, moves: loop.moves, lateMoves: loop.lateMoves }

  const uci = formatUci(move)
  try {
    const posted = await wire.move(gameId, uci)
    loop.answered = event.moves
    loop.moves.push(uci)
    loop.transportMs = posted.roundTripMs
    if (now() - receivedAt > remaining) loop.lateMoves += 1
    log(`submitted ${uci}`)
  } catch (error) {
    if (isUnauthorized(error)) return { reason: 'unauthorized' }
    log('move post failed')
  }
  return null
}

function isAutomaticEnd(state: GameState): boolean {
  if (state.gameStatus === 'checkmate' || state.gameStatus === 'stalemate') return true
  return state.gameStatus === 'draw' && isInsufficientMaterial(state.board)
}

function seatColor(event: Extract<LichessEvent, { type: 'position' }>, botId: BotId): PieceColor | null {
  if (event.whiteId !== null && sameAccount(event.whiteId, botId)) return 'white'
  if (event.blackId !== null && sameAccount(event.blackId, botId)) return 'black'
  return null
}

function isOngoing(status: string): boolean {
  return status === '' || status === 'started' || status === 'created'
}

function replayMoves(moves: string): { ok: true; state: GameState } | { ok: false; uci: string } {
  let state = initialGameState
  const tokens = moves.trim().length === 0 ? [] : moves.trim().split(/\s+/)
  for (const token of tokens) {
    const move = parseUci(token)
    if (!move) return { ok: false, uci: token }
    const piece = getPieceAtSquare(state.board, move.from)
    const promotes = piece?.type === 'pawn' && piece.color === state.currentPlayer && isPromotionRank(move.to, piece.color)
    if (promotes !== (move.promotion !== undefined)) return { ok: false, uci: token }
    if (!isLegalMoveForTurn(state, move)) return { ok: false, uci: token }
    const record = createMoveFromState(state, move.from, move.to, move.promotion, new Date(0))
    if (!record) return { ok: false, uci: token }
    state = applyMoveToState(state, record)
    if (state.gameStatus === 'draw' && !isInsufficientMaterial(state.board)) {
      state = { ...state, gameStatus: state.isInCheck ? 'check' : 'active' }
    }
  }
  return { ok: true, state }
}

function parseUci(token: string): EngineMove | null {
  if (token.length !== 4 && token.length !== 5) return null
  const from = token.slice(0, 2)
  const to = token.slice(2, 4)
  if (!isSquare(from) || !isSquare(to)) return null
  if (token.length === 4) return { from, to }
  const promotion = promotionPiece(token[4])
  if (!promotion) return null
  return { from, to, promotion }
}

function isSquare(value: string): value is Square {
  return value.length === 2 && FILES.includes(value[0]) && RANKS.includes(value[1])
}

function promotionPiece(letter: string): PromotionPiece | null {
  if (letter === 'q') return 'queen'
  if (letter === 'r') return 'rook'
  if (letter === 'b') return 'bishop'
  if (letter === 'n') return 'knight'
  return null
}

function formatUci(move: EngineMove): string {
  const letter = move.promotion === 'queen' ? 'q'
    : move.promotion === 'rook' ? 'r'
    : move.promotion === 'bishop' ? 'b'
    : move.promotion === 'knight' ? 'n'
    : ''
  return `${move.from}${move.to}${letter}`
}

async function enginePlay(state: GameState, thinkMs: number, signal?: AbortSignal): Promise<EngineMove | null> {
  const playing: GameState = {
    ...state,
    mode: 'pvai',
    aiSettings: {
      ...state.aiSettings,
      aiPlays: state.currentPlayer,
      style: 'balanced',
    },
  }
  return computeBestMove(playing, 6, moveTimeWithinCap(playing, thinkMs), { signal })
}

function isUnauthorized(error: unknown): boolean {
  return isWireStatus(error) && (error.status === 401 || error.status === 403)
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => { setTimeout(resolve, ms) })
}
