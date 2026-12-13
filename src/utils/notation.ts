import { Board, CastlingRights, ChessPiece, EngineMove, GameStatus, Move, PieceColor, PieceType, Square } from '../types/chess'
import { BOARD_SIZE, getPieceAtSquare, getSquareFromCoordinates } from './board'
import { attacksSquare, isMoveLegal } from './moveValidation'
import { applyEngineMove, buildMoveRecord } from './chessUtils'

export const getPieceNotationSymbol = (type: PieceType): string => {
  switch (type) {
    case 'king':
      return 'K'
    case 'queen':
      return 'Q'
    case 'rook':
      return 'R'
    case 'bishop':
      return 'B'
    case 'knight':
      return 'N'
    case 'pawn':
    default:
      return ''
  }
}

export const isCastlingMove = (piece: ChessPiece, from: Square, to: Square): 'O-O' | 'O-O-O' | null => {
  if (piece.type !== 'king') return null
  // Standard king-side and queen-side destinations from initial squares
  if (from === 'e1' && to === 'g1') return 'O-O'
  if (from === 'e1' && to === 'c1') return 'O-O-O'
  if (from === 'e8' && to === 'g8') return 'O-O'
  if (from === 'e8' && to === 'c8') return 'O-O-O'
  return null
}

// Determine if any other same-type piece (same color) can also move to `to` (legal move),
// requiring disambiguation in algebraic notation.
// CS-014: namesto generiranja celotnega seznama potez najprej uporabi poceni
// preverjanje napada (attacksSquare), šele nato potrdi legalnost s isMoveLegal.
const getOtherCandidateFromSquares = (board: Board, piece: ChessPiece, from: Square, to: Square): Square[] => {
  const others: Square[] = []
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c]
      if (!p) continue
      if (p.color !== piece.color) continue
      if (p.type !== piece.type) continue
      const sq = getSquareFromCoordinates(r, c)
      if (sq === from) continue
      if (!attacksSquare(board, sq, p, to)) continue
      if (!isMoveLegal(board, sq, to, p.color)) continue
      others.push(sq)
    }
  }
  return others
}

const getDisambiguationString = (from: Square, conflictSquares: Square[]): string => {
  if (conflictSquares.length === 0) return ''
  const fromFile = from[0]
  const fromRank = from[1]
  const files = conflictSquares.map(s => s[0])
  const ranks = conflictSquares.map(s => s[1])
  const fileUnique = !files.includes(fromFile)
  const rankUnique = !ranks.includes(fromRank)
  if (fileUnique) return fromFile
  if (rankUnique) return fromRank
  return `${fromFile}${fromRank}`
}

// Generate SAN (Standard Algebraic Notation) for a move
export const generateAlgebraicNotation = (
  board: Board,
  move: Move,
  resultStatus?: GameStatus
): string => {
  const { piece, from, to, captured, isEnPassant, promotion } = move

  // Castling
  const castle = isCastlingMove(piece, from, to)
  if (castle) {
    return castle + (resultStatus === 'checkmate' ? '#' : resultStatus === 'check' ? '+' : '')
  }

  const pieceSymbol = getPieceNotationSymbol(piece.type)

  // Pawn moves
  if (piece.type === 'pawn') {
    const isEp = !!isEnPassant
    const isCapture = !!captured || isEp
    const captureMark = isCapture ? 'x' : ''
    const base = isCapture ? `${from[0]}${captureMark}${to}` : `${to}`

    // Promotion support
    const isPromotion =
      (piece.color === 'white' && to[1] === '8') ||
      (piece.color === 'black' && to[1] === '1')
    const promoPiece = isPromotion ? (promotion ?? 'queen') : undefined
    const promoSuffix = promoPiece ? `=${getPieceNotationSymbol(promoPiece)}` : ''

    const epMark = isEp ? ' e.p.' : ''
    const suffix = resultStatus === 'checkmate' ? '#' : resultStatus === 'check' ? '+' : ''
    return base + promoSuffix + epMark + suffix
  }

  // Pieces other than pawn
  const conflicts = piece.type === 'king' ? [] : getOtherCandidateFromSquares(board, piece, from, to)
  const disamb = getDisambiguationString(from, conflicts)
  const captureMark = captured ? 'x' : ''
  const base = `${pieceSymbol}${disamb}${captureMark}${to}`
  const suffix = resultStatus === 'checkmate' ? '#' : resultStatus === 'check' ? '+' : ''
  return base + suffix
}

/**
 * Pretvori principal variation (zaporedje koordinatnih potez) v človeško berljiv
 * SAN zapis z oštevilčenimi potezami (npr. `1. e4 e5 2. Nf3 Nc6`). Poteze se
 * odigrajo na klonirani plošči, tako da so zajeti disambiguacija, zajemi,
 * rokada, en passant in promocija. Ob neveljavni potezi se obdelava ustavi.
 *
 * `startFullMoveNumber` določa številko prve poteze (polna poteza = poteza belih).
 */
export const formatPrincipalVariation = (
  pv: EngineMove[],
  board: Board,
  startingPlayer: PieceColor,
  castlingRights: CastlingRights,
  enPassantTarget: Square | null,
  startFullMoveNumber = 1
): string => {
  if (pv.length === 0) return ''

  const tokens: string[] = []
  let currentBoard = board
  let rights = castlingRights
  let ep = enPassantTarget
  let player = startingPlayer
  let moveNumber = startFullMoveNumber

  // Kadar je prva poteza na potezi črnega, označi nadaljevanje z "N...".
  if (player === 'black') tokens.push(`${moveNumber}...`)

  for (const { from, to, promotion } of pv) {
    const piece = getPieceAtSquare(currentBoard, from)
    if (!piece) break

    const applied = applyEngineMove(currentBoard, from, to, rights, ep, {
      applyPromotion: true,
      promotionPiece: promotion ?? 'queen',
    })
    if (!applied) break

    const move = buildMoveRecord({
      from,
      to,
      piece,
      captured: applied.captured,
      prevHasMoved: piece.hasMoved,
      prevCastlingRights: rights,
      prevEnPassantTarget: ep,
      isEnPassant: applied.isEnPassant,
      promotion: applied.promotedTo,
    })
    const san = generateAlgebraicNotation(currentBoard, move)

    if (player === 'white') {
      tokens.push(`${moveNumber}.`, san)
      moveNumber++
    } else {
      tokens.push(san)
    }

    currentBoard = applied.board
    rights = applied.nextRights
    ep = applied.nextEnPassant
    player = player === 'white' ? 'black' : 'white'
  }

  return tokens.join(' ')
}
