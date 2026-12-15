import { initialGameState } from '../hooks/gameReducer'
import { applyMoveToState, createMoveFromState, isPromotionRank } from '../hooks/moveStateHelpers'
import { GameState, PieceColor, PgnPosition, PromotionPiece, Square } from '../types/chess'
import { BOARD_SIZE, getPieceAtSquare, getSquareFromCoordinates } from './board'
import { getValidMoves } from './moveValidation'
import { generateAlgebraicNotation } from './notation'

const MOVE_TEXT_WIDTH = 80

export interface ExportPgnOptions {
  now?: Date
}

const pad = (value: number): string => String(value).padStart(2, '0')

const pgnDate = (date: Date): string =>
  `${date.getUTCFullYear()}.${pad(date.getUTCMonth() + 1)}.${pad(date.getUTCDate())}`

const sanForExport = (notation: string): string => notation.replace(/\s*e\.p\./g, '')

const playerName = (state: GameState, color: PieceColor): string => {
  if (state.mode === 'pvai' && state.aiSettings?.aiPlays === color) return 'Computer'
  return color === 'white' ? 'White' : 'Black'
}

/** PGN result from the side that would have to move. Checkmate means that side lost. */
const pgnResult = (state: GameState): string => {
  if (state.gameStatus === 'checkmate') {
    return state.currentPlayer === 'black' ? '1-0' : '0-1'
  }
  if (state.gameStatus === 'stalemate' || state.gameStatus === 'draw') return '1/2-1/2'
  return '*'
}

const formatMovetext = (state: GameState, result: string): string => {
  if (state.moveHistory.length === 0) return result
  const tokens: string[] = []
  state.moveHistory.forEach((move, index) => {
    if (index % 2 === 0) tokens.push(`${index / 2 + 1}.`)
    tokens.push(sanForExport(move.notation))
  })
  tokens.push(result)
  const lines: string[] = []
  let line = ''
  for (const token of tokens) {
    const next = line.length === 0 ? token : `${line} ${token}`
    if (next.length > MOVE_TEXT_WIDTH && line.length > 0) {
      lines.push(line)
      line = token
    } else {
      line = next
    }
  }
  if (line.length > 0) lines.push(line)
  return lines.join('\n')
}

/** Seven Tag Roster plus numbered SAN, wrapped near 80 columns. */
export const exportPgn = (state: GameState, options: ExportPgnOptions = {}): string => {
  const now = options.now ?? new Date()
  const result = pgnResult(state)
  const lines = [
    '[Event "Demo Chess Board"]',
    '[Site "Local"]',
    `[Date "${pgnDate(now)}"]`,
    '[Round "-"]',
    `[White "${playerName(state, 'white')}"]`,
    `[Black "${playerName(state, 'black')}"]`,
    `[Result "${result}"]`,
    '',
    formatMovetext(state, result),
  ]
  return `${lines.join('\n')}\n`
}

interface PgnTags {
  [name: string]: string
}

interface ParsedPgnGame {
  tags: PgnTags
  sans: string[]
}

export type { PgnPosition }

export type PgnFailure =
  | { code: 'empty' }
  | { code: 'illegal-move'; ply: number; token: string }
  | { code: 'unsupported-start' }

export type PgnLoad =
  | { ok: true; position: PgnPosition; tags: Readonly<Record<string, string>>; games: number }
  | { ok: false; failure: PgnFailure }

const STANDARD_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const positionFrom = (state: GameState): PgnPosition => ({
  board: state.board,
  currentPlayer: state.currentPlayer,
  moveHistory: state.moveHistory,
  gameStatus: state.gameStatus,
  isInCheck: state.isInCheck,
  castlingRights: state.castlingRights,
  enPassantTarget: state.enPassantTarget,
  halfMoveClock: state.halfMoveClock,
  positionCounts: state.positionCounts,
})

const startIsSupported = (tags: PgnTags): boolean => {
  if (tags.Variant !== undefined && tags.Variant !== 'Standard') return false
  if (tags.SetUp !== undefined && tags.SetUp !== '0' && tags.SetUp !== '1') return false
  if (tags.SetUp === '1' && tags.FEN === undefined) return false
  if (tags.FEN !== undefined && tags.FEN !== STANDARD_FEN) return false
  return true
}

const RESULT_TOKEN = /^(1-0|0-1|1\/2-1\/2|\*)$/
const MOVE_NUMBER_TOKEN = /^\d+\.+$/
const EP_TOKEN = /^e\.?p\.?$/i
const NAG_TOKEN = /^\$\d+$/
const ANNOTATION_TOKEN = /^[!?]+$/
const PROMOTION_PIECES: PromotionPiece[] = ['queen', 'rook', 'bishop', 'knight']

const canonicalSan = (san: string): string =>
  san
    .replace(/\s*e\.p\./gi, '')
    .replace(/[+#]/g, '')
    .replace(/[!?]+/g, '')
    .replace(/0-0-0/g, 'O-O-O')
    .replace(/0-0/g, 'O-O')
    .replace(/=/g, '')
    .trim()

const readTag = (body: string): { name: string; value: string } | null => {
  const match = body.match(/^([A-Za-z0-9_]+)\s+"(.*)"$/)
  if (!match) return null
  return { name: match[1], value: match[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\') }
}

const parsePgnGames = (input: string): ParsedPgnGame[] => {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  const games: ParsedPgnGame[] = []
  let tags: PgnTags = {}
  let sans: string[] = []
  let sawMoveText = false
  let i = 0

  const flush = () => {
    if (!sawMoveText && Object.keys(tags).length === 0) return
    games.push({ tags, sans })
    tags = {}
    sans = []
    sawMoveText = false
  }

  while (i < text.length) {
    const char = text[i]
    if (/\s/.test(char)) {
      i += 1
      continue
    }

    if (char === '[') {
      if (sawMoveText) flush()
      const end = text.indexOf(']', i)
      if (end === -1) break
      const tag = readTag(text.slice(i + 1, end).trim())
      if (tag) tags[tag.name] = tag.value
      i = end + 1
      continue
    }

    if (char === '{') {
      const end = text.indexOf('}', i)
      i = end === -1 ? text.length : end + 1
      sawMoveText = true
      continue
    }

    if (char === ';') {
      const end = text.indexOf('\n', i)
      i = end === -1 ? text.length : end + 1
      sawMoveText = true
      continue
    }

    if (char === '(') {
      let depth = 0
      while (i < text.length) {
        const current = text[i]
        if (current === '{') {
          const end = text.indexOf('}', i)
          i = end === -1 ? text.length : end + 1
          continue
        }
        if (current === ';') {
          const end = text.indexOf('\n', i)
          i = end === -1 ? text.length : end + 1
          continue
        }
        i += 1
        if (current === '(') depth += 1
        else if (current === ')') {
          depth -= 1
          if (depth === 0) break
        }
      }
      sawMoveText = true
      continue
    }

    if (char === ')') {
      i += 1
      continue
    }

    let end = i
    while (end < text.length && !/[\s{();]/.test(text[end])) end += 1
    const token = text.slice(i, end)
    i = end
    if (!token) continue
    sawMoveText = true
    if (RESULT_TOKEN.test(token) || MOVE_NUMBER_TOKEN.test(token) || EP_TOKEN.test(token) || NAG_TOKEN.test(token) || ANNOTATION_TOKEN.test(token)) {
      continue
    }
    sans.push(token)
  }

  flush()
  return games
}

const promotionChoices = (state: GameState, from: Square, to: Square): Array<PromotionPiece | undefined> => {
  const piece = getPieceAtSquare(state.board, from)
  if (!piece || piece.type !== 'pawn' || !isPromotionRank(to, piece.color)) return [undefined]
  return [...PROMOTION_PIECES]
}

const matchSan = (
  state: GameState,
  san: string
): { from: Square; to: Square; promotion?: PromotionPiece } | null => {
  const wanted = canonicalSan(san)
  const matches: Array<{ from: Square; to: Square; promotion?: PromotionPiece }> = []

  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      const from = getSquareFromCoordinates(row, col)
      const piece = getPieceAtSquare(state.board, from)
      if (!piece || piece.color !== state.currentPlayer) continue
      const targets = getValidMoves(state.board, from, piece.color, state.castlingRights, state.enPassantTarget)
      for (const to of targets) {
        for (const promotion of promotionChoices(state, from, to)) {
          const record = createMoveFromState(state, from, to, promotion)
          if (!record) continue
          const generated = canonicalSan(generateAlgebraicNotation(state.board, record))
          if (generated === wanted) matches.push({ from, to, promotion })
        }
      }
    }
  }

  return matches.length === 1 ? matches[0] : null
}

/** Replay the first game from the standard starting position. */
export const loadPgn = (input: string, options: ExportPgnOptions = {}): PgnLoad => {
  const games = parsePgnGames(input)
  const game = games[0]
  if (!game) return { ok: false, failure: { code: 'empty' } }
  if (!startIsSupported(game.tags)) return { ok: false, failure: { code: 'unsupported-start' } }

  const now = options.now ?? new Date()
  let state = initialGameState
  for (let index = 0; index < game.sans.length; index += 1) {
    const san = game.sans[index]
    const match = matchSan(state, san)
    const record = match ? createMoveFromState(state, match.from, match.to, match.promotion, now) : null
    if (!match || !record) {
      return { ok: false, failure: { code: 'illegal-move', ply: index + 1, token: san } }
    }
    state = applyMoveToState(state, record)
  }

  return { ok: true, position: positionFrom(state), tags: game.tags, games: games.length }
}
