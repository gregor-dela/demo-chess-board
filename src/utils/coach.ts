import type { Board, ChessPiece, GameStatus, MoveGrade, PieceColor, PieceType, Square } from '../types/chess'
import { getPieceAtSquare } from './board'
import { applyEngineMove, buildMoveRecord } from './chessUtils'
import { computeGameStatus } from './moveValidation'
import { generateAlgebraicNotation } from './notation'

export interface QuizMove {
  from: Square
  to: Square
}

export interface QuizPosition {
  id: string
  fen: string
  mateIn: 1 | 2 | 3
  line: readonly QuizMove[]
  explanation: string
}

export interface LoadedQuiz {
  board: Board
  turn: PieceColor
  castlingRights: {
    white: { kingSide: boolean; queenSide: boolean }
    black: { kingSide: boolean; queenSide: boolean }
  }
}

const QUIZ_RIGHTS: LoadedQuiz['castlingRights'] = {
  white: { kingSide: false, queenSide: false },
  black: { kingSide: false, queenSide: false },
}

const FEN_PIECE: Record<string, { type: PieceType; color: PieceColor }> = {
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

export const QUIZ_POSITIONS: readonly QuizPosition[] = [
  {
    id: 'back-rank-rook',
    fen: '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1',
    mateIn: 1,
    line: [{ from: 'a1', to: 'a8' }],
    explanation: "Back-rank mate: the king's own pawns block every escape from the rook.",
  },
  {
    id: 'back-rank-queen',
    fen: '6k1/5ppp/8/8/8/8/8/3QK3 w - - 0 1',
    mateIn: 1,
    line: [{ from: 'd1', to: 'd8' }],
    explanation: "Back-rank mate: the king's own pawns block every escape from the queen.",
  },
  {
    id: 'smothered-knight',
    fen: '6rk/5ppp/8/6N1/8/8/8/4K3 w - - 0 1',
    mateIn: 1,
    line: [{ from: 'g5', to: 'f7' }],
    explanation: "Smothered mate: the king's own rook and pawns block every flight square.",
  },
  {
    id: 'scholar-queen',
    fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    mateIn: 1,
    line: [{ from: 'h5', to: 'f7' }],
    explanation: 'The bishop protects the queen on f7, so the king has no capture or flight.',
  },
  {
    id: 'rook-cutoff',
    fen: '4k3/8/3K4/8/8/8/8/R6R w - - 0 1',
    mateIn: 2,
    line: [
      { from: 'a1', to: 'f1' },
      { from: 'e8', to: 'd8' },
      { from: 'f1', to: 'f8' },
    ],
    explanation: 'One rook cuts the king off so the other rook can mate on the eighth rank.',
  },
  {
    id: 'queen-file',
    fen: '2k5/8/1K6/8/8/8/8/7Q w - - 0 1',
    mateIn: 2,
    line: [
      { from: 'h1', to: 'd1' },
      { from: 'c8', to: 'b8' },
      { from: 'd1', to: 'd8' },
    ],
    explanation: 'The queen checks along the d-file and then mates on the back rank.',
  },
  {
    id: 'king-step',
    fen: 'k7/8/2K5/8/8/8/8/7Q w - - 0 1',
    mateIn: 2,
    line: [
      { from: 'c6', to: 'c7' },
      { from: 'a8', to: 'a7' },
      { from: 'h1', to: 'a1' },
    ],
    explanation: 'The king takes the flight squares so the queen can mate on the a-file.',
  },
  {
    id: 'rook-and-pawn',
    fen: 'k7/p7/K7/8/8/8/8/1R6 w - - 0 1',
    mateIn: 3,
    line: [
      { from: 'b1', to: 'c1' },
      { from: 'a8', to: 'b8' },
      { from: 'c1', to: 'c2' },
      { from: 'b8', to: 'a8' },
      { from: 'c2', to: 'c8' },
    ],
    explanation: 'The rook drives the king back and mates on the eighth rank beside the pawn.',
  },
  {
    id: 'black-rooks',
    fen: '4k2r/8/4K3/8/8/8/8/7r b - - 0 1',
    mateIn: 3,
    line: [
      { from: 'h8', to: 'h5' },
      { from: 'e6', to: 'f6' },
      { from: 'h1', to: 'g1' },
      { from: 'f6', to: 'e6' },
      { from: 'g1', to: 'g6' },
    ],
    explanation: 'The two rooks check in turn until the king is mated on the sixth rank.',
  },
  {
    id: 'open-file',
    fen: '2k5/8/8/2K5/8/8/8/R6R w - - 0 1',
    mateIn: 3,
    line: [
      { from: 'c5', to: 'c6' },
      { from: 'c8', to: 'd8' },
      { from: 'a1', to: 'e1' },
      { from: 'd8', to: 'c8' },
      { from: 'e1', to: 'e8' },
    ],
    explanation: 'The king steps forward and a rook mates the king on the open e-file.',
  },
]

export function loadQuiz(position: QuizPosition): LoadedQuiz {
  const [placement, active] = position.fen.split(' ')
  const board: Board = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => null))
  placement.split('/').forEach((rank, row) => {
    let col = 0
    for (const symbol of rank) {
      if (symbol >= '1' && symbol <= '8') {
        col += Number(symbol)
      } else {
        const piece = FEN_PIECE[symbol]
        board[row][col] = { type: piece.type, color: piece.color, hasMoved: true }
        col += 1
      }
    }
  })
  return { board, turn: active === 'b' ? 'black' : 'white', castlingRights: QUIZ_RIGHTS }
}

export function hintForMove(
  move: { color: PieceColor; piece: PieceType; to: Square; san: string },
  level: 1 | 2 | 3
): string {
  if (level === 1) {
    const side = move.to[0] <= 'd' ? 'queenside' : 'kingside'
    return `Move a ${move.color} piece to the ${side}.`
  }
  if (level === 2) return `Move the ${move.piece}.`
  return `The move is ${move.san}.`
}

export function solutionHints(position: QuizPosition): readonly [string, string, string] {
  const loaded = loadQuiz(position)
  const step = position.line[0]
  const piece = getPieceAtSquare(loaded.board, step.from) as ChessPiece
  const captured = getPieceAtSquare(loaded.board, step.to)
  const applied = applyEngineMove(loaded.board, step.from, step.to, loaded.castlingRights, null, {
    applyPromotion: true,
  })!
  const nextTurn: PieceColor = loaded.turn === 'white' ? 'black' : 'white'
  const status = computeGameStatus(applied.board, nextTurn, applied.nextRights, applied.nextEnPassant)
  const record = buildMoveRecord({
    from: step.from,
    to: step.to,
    piece,
    captured,
    prevHasMoved: piece.hasMoved,
    prevCastlingRights: loaded.castlingRights,
    prevEnPassantTarget: null,
  })
  const notationStatus = status === 'checkmate' || status === 'check' ? status : 'active'
  const san = generateAlgebraicNotation(loaded.board, record, notationStatus)
  const described = { color: piece.color, piece: piece.type, to: step.to, san }
  return [
    hintForMove(described, 1),
    hintForMove(described, 2),
    hintForMove(described, 3),
  ] as const
}

export function gradeAnswer(input: {
  matchesSolution: boolean
  isCheckmate: boolean
  givesCheck: boolean
}): MoveGrade {
  if (input.matchesSolution || input.isCheckmate) return 'good'
  if (input.givesCheck) return 'mistake'
  return 'blunder'
}

export function gradeQuiz(
  index: number,
  history: readonly { from: Square; to: Square }[],
  status: { gameStatus: GameStatus; isInCheck: boolean }
): MoveGrade | null {
  if (history.length === 0) return null
  const last = history[history.length - 1]
  const solution = QUIZ_POSITIONS[index].line[0]
  return gradeAnswer({
    matchesSolution: last.from === solution.from && last.to === solution.to,
    isCheckmate: status.gameStatus === 'checkmate',
    givesCheck: status.isInCheck,
  })
}
