import {
  DEFAULT_PGN_HEADERS,
  EngineMove,
  GameState,
  GameStatus,
  LoadedGame,
  PgnHeaders,
  PromotionPiece,
} from '../types/chess'
import { getSquareFromCoordinates } from './board'
import { generatePositionKey } from './chessUtils'
import { formatFen, loadFen, STANDARD_INITIAL_FEN } from './fen'
import { initialGameState, seedPositionCounts } from '../hooks/gameReducer'
import { applyMoveToState, createMoveFromState } from '../hooks/moveStateHelpers'
import { computeGameStatus, getValidMoves } from './moveValidation'

const PROMOTIONS: PromotionPiece[] = ['queen', 'rook', 'bishop', 'knight']
const MOVE_EPOCH = new Date(0)

const SAN_TOKEN =
  /^(?:O-O-O|O-O|[KQRBN][a-h][1-8]x?[a-h][1-8]|[KQRBN][a-h]x?[a-h][1-8]|[KQRBN][1-8]x?[a-h][1-8]|[KQRBN]x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)[+#]?$/

const RESULT_TOKEN = /^(?:1-0|0-1|1\/2-1\/2|\*)$/
const TAG_LINE = /^\[([A-Za-z0-9_]+)\s+"((?:\\.|[^"\\])*)"\]$/

export type PgnImport =
  | { ok: true; game: LoadedGame }
  | { ok: false; error: string }

function reject(error: string): never {
  throw new Error(error)
}

const escapeTag = (value: string): string => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

const unescapeTag = (value: string): string => value.replace(/\\(.)/g, '$1')

const tagLine = (name: string, value: string): string => `[${name} "${escapeTag(value)}"]`

const headerValue = (tags: Record<string, string>, name: string): string | undefined => {
  const key = Object.keys(tags).find((item) => item.toLowerCase() === name.toLowerCase())
  return key === undefined ? undefined : tags[key]
}

export const pgnResult = (state: Pick<GameState, 'gameStatus' | 'currentPlayer'>): '1-0' | '0-1' | '1/2-1/2' | '*' => {
  if (state.gameStatus === 'checkmate') {
    return state.currentPlayer === 'white' ? '0-1' : '1-0'
  }
  if (state.gameStatus === 'stalemate' || state.gameStatus === 'draw') return '1/2-1/2'
  return '*'
}

const fileSan = (notation: string): string => notation.replace(/ e\.p\./g, '')

const movetext = (state: GameState): string => {
  const moves = state.moveHistory
  if (moves.length === 0) return ''
  const tokens: string[] = []
  let number = state.startFullMove || 1
  let index = 0
  if (moves[0].piece.color === 'black') {
    tokens.push(`${number}...`, fileSan(moves[0].notation))
    index = 1
    number += 1
  }
  for (; index < moves.length; index += 2) {
    tokens.push(`${number}.`, fileSan(moves[index].notation))
    if (moves[index + 1]) tokens.push(fileSan(moves[index + 1].notation))
    number += 1
  }
  return tokens.join(' ')
}

export const exportPgn = (state: GameState): string => {
  const headers = state.pgnHeaders ?? DEFAULT_PGN_HEADERS
  const result = pgnResult(state)
  const lines = [
    tagLine('Event', headers.event),
    tagLine('Site', headers.site),
    tagLine('Date', headers.date),
    tagLine('Round', headers.round),
    tagLine('White', headers.white),
    tagLine('Black', headers.black),
    tagLine('Result', result),
  ]
  if (state.startFen) {
    lines.push(tagLine('SetUp', '1'))
    lines.push(tagLine('FEN', state.startFen))
  }
  const moves = movetext(state)
  const body = moves ? `${moves} ${result}` : result
  return [...lines, '', body, ''].join('\n')
}

const normalizeMoveToken = (raw: string): string => {
  let token = raw.trim()
  while (/(?:\$\d+|[?!]+)$/.test(token)) {
    token = token.replace(/(?:\$\d+|[?!]+)$/, '')
  }
  token = token.replace(/e\.p\.$/i, '')
  if (token.startsWith('0-0-0')) token = `O-O-O${token.slice(5)}`
  else if (token.startsWith('0-0')) token = `O-O${token.slice(3)}`
  token = token.replace(/^([a-h]x[a-h][18])([QRBN])(?=[+#]|$)/, '$1=$2')
  token = token.replace(/^([a-h][18])([QRBN])(?=[+#]|$)/, '$1=$2')
  return token
}

const expandToken = (part: string): string[] => {
  if (/^\d+\.+$/.test(part)) return []
  const glued = part.match(/^(\d+)\.+(.+)$/)
  if (glued) return [glued[2]]
  return [part]
}

interface ParsedMoves {
  moves: string[]
  result: string | null
}

const parseMovetext = (source: string): ParsedMoves => {
  const withoutPercents = source
    .split('\n')
    .filter((line) => !line.trim().startsWith('%'))
    .join('\n')
  const withoutLineComments = withoutPercents.replace(/;[^\n]*/g, ' ')
  if (withoutLineComments.includes('{') && !/\{[^}]*\}/.test(withoutLineComments)) {
    reject('This PGN could not be read.')
  }
  const stripped = withoutLineComments.replace(/\{[^}]*\}/g, ' ')
  if (stripped.includes('{') || stripped.includes('}')) reject('This PGN could not be read.')
  if (stripped.includes('(') || stripped.includes(')')) reject('Variations are not supported.')
  if (/^\s*\[[A-Za-z0-9_]+\s+"/m.test(stripped)) reject('Multiple games are not supported.')

  const moves: string[] = []
  let result: string | null = null
  for (const part of stripped.split(/\s+/)) {
    if (!part) continue
    for (const piece of expandToken(part)) {
      if (RESULT_TOKEN.test(piece)) {
        if (result) reject('This PGN could not be read.')
        result = piece
        continue
      }
      if (result) reject('This PGN could not be read.')
      if (piece === '--' || piece === 'Z0') reject('Null moves are not supported.')
      if (/^\$\d+$/.test(piece) || /^e\.p\.$/i.test(piece)) continue
      const token = normalizeMoveToken(piece)
      if (!SAN_TOKEN.test(token)) reject('This PGN could not be read.')
      moves.push(token)
    }
  }
  return { moves, result }
}

const readTags = (text: string): { tags: Record<string, string>; movetext: string } => {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const tags: Record<string, string> = {}
  let index = 0
  for (; index < lines.length; index++) {
    const line = lines[index].trim()
    if (line === '' || line.startsWith('%')) continue
    const match = line.match(TAG_LINE)
    if (!match) break
    tags[match[1]] = unescapeTag(match[2])
  }
  return { tags, movetext: lines.slice(index).join('\n') }
}

const headersFrom = (tags: Record<string, string>): PgnHeaders => ({
  event: headerValue(tags, 'Event') ?? DEFAULT_PGN_HEADERS.event,
  site: headerValue(tags, 'Site') ?? DEFAULT_PGN_HEADERS.site,
  date: headerValue(tags, 'Date') ?? DEFAULT_PGN_HEADERS.date,
  round: headerValue(tags, 'Round') ?? DEFAULT_PGN_HEADERS.round,
  white: headerValue(tags, 'White') ?? DEFAULT_PGN_HEADERS.white,
  black: headerValue(tags, 'Black') ?? DEFAULT_PGN_HEADERS.black,
})

const isTerminal = (status: GameStatus): boolean =>
  status === 'checkmate' || status === 'stalemate' || status === 'draw'

const withStatus = (state: GameState): GameState => {
  const base = computeGameStatus(state.board, state.currentPlayer, state.castlingRights, state.enPassantTarget)
  const key = generatePositionKey(state.board, state.currentPlayer, state.castlingRights, state.enPassantTarget)
  const status: GameStatus =
    base === 'checkmate' || base === 'stalemate'
      ? base
      : state.halfMoveClock >= 100 || (state.positionCounts[key] ?? 0) >= 3
        ? 'draw'
        : base
  return {
    ...state,
    gameStatus: status,
    isInCheck: base === 'check' || base === 'checkmate',
  }
}

const legalMoves = (state: GameState): EngineMove[] => {
  const found: EngineMove[] = []
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = state.board[row][col]
      if (!piece || piece.color !== state.currentPlayer) continue
      const from = getSquareFromCoordinates(row, col)
      const targets = getValidMoves(state.board, from, piece.color, state.castlingRights, state.enPassantTarget)
      for (const to of targets) {
        const promotes = piece.type === 'pawn' && (to[1] === '8' || to[1] === '1')
        if (promotes) {
          for (const promotion of PROMOTIONS) found.push({ from, to, promotion })
        } else {
          found.push({ from, to })
        }
      }
    }
  }
  return found
}

const sanFor = (state: GameState, move: EngineMove): string => {
  const record = createMoveFromState(state, move.from, move.to, move.promotion, MOVE_EPOCH)
  if (!record) reject('This PGN could not be read.')
  const next = applyMoveToState(state, record)
  return fileSan(next.moveHistory[next.moveHistory.length - 1]?.notation ?? '')
}

const sameMove = (left: string, right: string): boolean =>
  left === right || left.replace(/[+#]$/, '') === right.replace(/[+#]$/, '')

const playToken = (state: GameState, token: string): GameState => {
  if (isTerminal(state.gameStatus)) reject(`Illegal move: ${token}`)
  const matches = legalMoves(state).filter((move) => sameMove(sanFor(state, move), token))
  if (matches.length === 0) reject(`Illegal move: ${token}`)
  if (matches.length > 1) reject(`Ambiguous move: ${token}`)
  const chosen = matches[0]
  const record = createMoveFromState(state, chosen.from, chosen.to, chosen.promotion, MOVE_EPOCH)
  if (!record) reject(`Illegal move: ${token}`)
  return applyMoveToState(state, record)
}

const agrees = (given: string | null | undefined, computed: string): boolean =>
  !given || given === '*' || given === computed

const toLoaded = (state: GameState): LoadedGame => ({
  board: state.board,
  currentPlayer: state.currentPlayer,
  moveHistory: state.moveHistory,
  gameStatus: state.gameStatus,
  isInCheck: state.isInCheck,
  castlingRights: state.castlingRights,
  enPassantTarget: state.enPassantTarget,
  halfMoveClock: state.halfMoveClock,
  positionCounts: state.positionCounts,
  pgnHeaders: state.pgnHeaders,
  startFen: state.startFen,
  startFullMove: state.startFullMove,
})

export const importPgn = (text: string): PgnImport => {
  if (text.trim() === '') return { ok: false, error: 'Enter a PGN to import.' }
  try {
    const { tags, movetext } = readTags(text)
    const fen = headerValue(tags, 'FEN')
    let loaded = null
    if (fen !== undefined) {
      try {
        loaded = loadFen(fen)
      } catch {
        return { ok: false, error: 'The starting position could not be read.' }
      }
    }
    const start = loaded ?? loadFen(STANDARD_INITIAL_FEN)
    const canonical = formatFen(start)
    const headers = headersFrom(tags)
    let state = withStatus(seedPositionCounts({
      ...initialGameState,
      board: start.board,
      currentPlayer: start.turn,
      castlingRights: start.rights,
      enPassantTarget: start.enPassant,
      halfMoveClock: start.halfMoveClock,
      positionCounts: {},
      moveHistory: [],
      redoHistory: [],
      redoGroups: [],
      selectedSquare: null,
      validMoves: [],
      pendingPromotion: null,
      premove: null,
      premoveNotice: null,
      pgnHeaders: headers,
      startFen: canonical === STANDARD_INITIAL_FEN ? null : canonical,
      startFullMove: start.fullMoveNumber,
    }))

    const parsed = parseMovetext(movetext)
    for (const token of parsed.moves) {
      state = playToken(state, token)
    }
    const computed = pgnResult(state)
    const headerResult = headerValue(tags, 'Result') ?? null
    if (!agrees(headerResult, computed) || !agrees(parsed.result, computed)) {
      reject('The result does not match the position.')
    }
    return { ok: true, game: toLoaded(state) }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'This PGN could not be read.'
    return { ok: false, error: message }
  }
}
