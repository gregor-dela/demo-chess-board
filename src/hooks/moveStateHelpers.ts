import { EngineMove, GameState, GameStatus, Move, PieceColor, PieceType, Square } from '../types/chess'
import {
  applyEngineMove,
  buildMoveRecord,
  generatePositionKey,
  undoCastlingRookMove,
} from '../utils/chessUtils'
import {
  cloneBoard,
  getCoordinatesFromSquare,
  getPieceAtSquare,
  getSquareFromCoordinates,
} from '../utils/board'
import { generateAlgebraicNotation } from '../utils/notation'
import { computeGameStatus, isEnPassantMove, getValidMoves } from '../utils/moveValidation'

/** Zaseje začetno pozicijo v `positionCounts`, da trikratno ponavljanje šteje tudi prvo pozicijo. */
export const seedPositionCounts = (state: GameState): GameState => {
  const key = generatePositionKey(
    state.board,
    state.currentPlayer,
    state.castlingRights,
    state.enPassantTarget
  )

  if (state.positionCounts?.[key]) {
    return state
  }

  return {
    ...state,
    positionCounts: {
      ...(state.positionCounts ?? {}),
      [key]: state.positionCounts?.[key] ?? 1,
    },
  }
}

/**
 * Zgradi popoln zapis poteze (Move) iz trenutnega stanja in koordinat.
 * Vsebuje vse `prevXxx` vrednosti, potrebne za kasnejši undo.
 * Vrne `null`, kadar na izvornem polju ni figure.
 */
export const createMoveFromState = (
  state: GameState,
  from: Square,
  to: Square,
  promotion?: PieceType,
  timestamp?: Date
): Move | null => {
  const piece = getPieceAtSquare(state.board, from)
  if (!piece) return null

  const isEnPassant = isEnPassantMove(state.board, from, to, state.enPassantTarget)
  const [fromRow] = getCoordinatesFromSquare(from)
  const [toRow, toCol] = getCoordinatesFromSquare(to)
  const enPassantCaptureSquare = isEnPassant ? getSquareFromCoordinates(fromRow, toCol) : undefined
  const captured = isEnPassant
    ? (enPassantCaptureSquare ? getPieceAtSquare(state.board, enPassantCaptureSquare) : null)
    : state.board[toRow][toCol]

  return buildMoveRecord({
    from,
    to,
    piece,
    captured: captured || undefined,
    prevHasMoved: piece.hasMoved,
    prevCapturedHasMoved: captured ? captured.hasMoved : undefined,
    prevCastlingRights: state.castlingRights,
    prevEnPassantTarget: state.enPassantTarget,
    isEnPassant: isEnPassant || undefined,
    enPassantCaptureSquare,
    promotion,
    prevHalfMoveClock: state.halfMoveClock,
    prevPositionCounts: state.positionCounts,
    timestamp,
  })
}

/** Končna stanja: ob njih premove zavržemo (ne izvedemo). */
const isTerminalStatus = (status: GameStatus): boolean =>
  status === 'checkmate' || status === 'stalemate' || status === 'draw'

/** Ali je cilj promocijsko polje za dano barvo. */
export const isPromotionRank = (square: Square, color: PieceColor): boolean =>
  (color === 'white' && square[1] === '8') || (color === 'black' && square[1] === '1')

/**
 * Preveri, ali je poteza zakonita za trenutno stran na potezi glede na živo ploščo,
 * pravice rokade, en passant in pravila promocijske vrste.
 */
export const isLegalMoveForTurn = (state: GameState, move: EngineMove): boolean => {
  if (state.gameStatus !== 'active' && state.gameStatus !== 'check') return false
  const piece = getPieceAtSquare(state.board, move.from)
  if (!piece || piece.color !== state.currentPlayer) return false
  const legalTargets = getValidMoves(
    state.board,
    move.from,
    state.currentPlayer,
    state.castlingRights,
    state.enPassantTarget
  )
  if (!legalTargets.includes(move.to)) return false
  if (move.promotion === undefined) return true
  return piece.type === 'pawn' && isPromotionRank(move.to, piece.color) &&
    ['queen', 'rook', 'bishop', 'knight'].includes(move.promotion)
}

/**
 * Skupna jedrna logika premika: premakne figuro, izvede castling/en passant/promocijo,
 * posodobi pravice, pol ure, števec ponovitev in status. Uporabljata jo apply in redo.
 */
const applyMoveCore = (
  state: GameState,
  move: Move,
  options: { executePremove?: boolean } = {}
): GameState => {
  const { executePremove = true } = options
  const applied = applyEngineMove(
    state.board,
    move.from,
    move.to,
    state.castlingRights,
    state.enPassantTarget,
    {
      applyPromotion: true,
      promotionPiece: move.promotion ?? 'queen',
    }
  )
  if (!applied) return state

  const { board, nextEnPassant: nextEnPassantTarget, nextRights: nextCastlingRights } = applied

  const opponent: PieceColor = state.currentPlayer === 'white' ? 'black' : 'white'
  const computedStatus = computeGameStatus(board, opponent, nextCastlingRights, nextEnPassantTarget)
  const didCapture = !!move.captured
  const newHalfMoveClock = move.piece.type === 'pawn' || move.promotion || didCapture
    ? 0
    : (state.halfMoveClock ?? 0) + 1

  const key = generatePositionKey(board, opponent, nextCastlingRights, nextEnPassantTarget)
  const newCounts = { ...(state.positionCounts ?? {}) }
  newCounts[key] = (newCounts[key] ?? 0) + 1
  const isDraw = newCounts[key] >= 3 || newHalfMoveClock >= 100
  const finalStatus: GameStatus =
    computedStatus === 'checkmate' || computedStatus === 'stalemate'
      ? computedStatus
      : isDraw
        ? 'draw'
        : computedStatus
  const notationStatus: GameStatus =
    computedStatus === 'checkmate' || computedStatus === 'check'
      ? computedStatus
      : finalStatus
  const notation = generateAlgebraicNotation(state.board, move, notationStatus)

  const next: GameState = {
    ...state,
    board,
    currentPlayer: opponent,
    moveHistory: [...state.moveHistory, { ...move, notation }],
    redoHistory: [],
    redoGroups: [],
    selectedSquare: null,
    validMoves: [],
    pendingPromotion: null,
    isInCheck: computedStatus === 'check' || computedStatus === 'checkmate',
    gameStatus: finalStatus,
    castlingRights: nextCastlingRights,
    enPassantTarget: nextEnPassantTarget,
    halfMoveClock: newHalfMoveClock,
    positionCounts: newCounts,
    premove: null,
    premoveNotice: null,
  }

  // Izvedba vnaprej nastavljene poteze (premove), če je po tej potezi na vrsti njen avtor.
  // Pri ponovnem predvajanju (redo) se vnaprej nastavljenih potez nikoli ne porablja.
  const pending = executePremove ? state.premove : null
  if (pending && pending.color === next.currentPlayer) {
    if (!isTerminalStatus(next.gameStatus)) {
      const legalTargets = getValidMoves(next.board, pending.from, pending.color, next.castlingRights, next.enPassantTarget)
      if (legalTargets.includes(pending.to)) {
        const promotion = pending.pieceType === 'pawn' && isPromotionRank(pending.to, pending.color) ? 'queen' : undefined
        const premoveMove = createMoveFromState(next, pending.from, pending.to, promotion, move.timestamp)
        if (premoveMove) {
          // `next.premove` je null → rekurzivni klic ne ponovi logike premove.
          return { ...applyMoveCore(next, premoveMove), premoveNotice: 'played' }
        }
      }
    }
    return { ...next, premoveNotice: 'discarded' }
  }

  return next
}

/** Izvede potezo na stanju (kot MAKE_MOVE / COMPLETE_PROMOTION). */
export const applyMoveToState = (state: GameState, move: Move): GameState => applyMoveCore(state, move)

/**
 * Inverz apply: restori vse vrednosti iz `move.prevXxx` in premakne potezo v redo zgodovino.
 */
export const undoMoveInState = (state: GameState, move: Move): GameState => {
  const board = cloneBoard(state.board)
  const [fromRow, fromCol] = getCoordinatesFromSquare(move.from)
  const [toRow, toCol] = getCoordinatesFromSquare(move.to)
  const wasCastling = move.piece.type === 'king' && Math.abs(toCol - fromCol) === 2

  board[fromRow][fromCol] = { ...move.piece, hasMoved: move.prevHasMoved }

  if (move.isEnPassant && move.enPassantCaptureSquare && move.captured) {
    board[toRow][toCol] = null
    const [capRow, capCol] = getCoordinatesFromSquare(move.enPassantCaptureSquare)
    board[capRow][capCol] = { ...move.captured, hasMoved: move.prevCapturedHasMoved ?? move.captured.hasMoved }
  } else if (move.captured) {
    board[toRow][toCol] = { ...move.captured, hasMoved: move.prevCapturedHasMoved ?? move.captured.hasMoved }
  } else {
    board[toRow][toCol] = null
  }

  if (wasCastling) {
    undoCastlingRookMove(board, fromRow, fromCol, toCol)
  }

  const previousPlayer: PieceColor = state.currentPlayer === 'white' ? 'black' : 'white'
  const prevRights = move.prevCastlingRights
  const prevEnPassant = move.prevEnPassantTarget ?? null
  const statusBase = computeGameStatus(board, previousPlayer, prevRights, prevEnPassant)

  const key = generatePositionKey(board, previousPlayer, prevRights, prevEnPassant)
  const counts = move.prevPositionCounts ?? {}
  const isDraw = (counts[key] ?? 0) >= 3 || (move.prevHalfMoveClock ?? 0) >= 100
  const finalStatus: GameStatus =
    statusBase === 'checkmate' || statusBase === 'stalemate'
      ? statusBase
      : isDraw
        ? 'draw'
        : statusBase

  return {
    ...state,
    board,
    currentPlayer: previousPlayer,
    moveHistory: state.moveHistory.slice(0, -1),
    redoHistory: [...state.redoHistory, move],
    selectedSquare: null,
    validMoves: [],
    pendingPromotion: null,
    premove: null,
    premoveNotice: null,
    isInCheck: statusBase === 'check' || statusBase === 'checkmate',
    gameStatus: finalStatus,
    castlingRights: prevRights,
    enPassantTarget: prevEnPassant,
    halfMoveClock: move.prevHalfMoveClock ?? 0,
    positionCounts: move.prevPositionCounts ?? {},
  }
}

/** Ponovno izvede potezo iz redo zgodovine (inverz undo), brez porabe premove. */
export const redoMoveInState = (state: GameState, move: Move): GameState => ({
  ...applyMoveCore(
    {
      ...state,
      selectedSquare: null,
      validMoves: [],
      pendingPromotion: null,
      premove: null,
      premoveNotice: null,
    },
    move,
    { executePremove: false }
  ),
  redoHistory: state.redoHistory.slice(0, -1),
  redoGroups: state.redoGroups ?? [],
})

/** Transakcijski Undo na ravni reduktorja: v PvAI razveljavi par (AI + človek), sicer eno polpotezo. */
export const undoTurn = (state: GameState): GameState => {
  if (state.moveHistory.length === 0) return state

  const aiColor = state.aiSettings?.aiPlays ?? 'black'
  const lastMove = state.moveHistory[state.moveHistory.length - 1]
  const prevMove = state.moveHistory.length >= 2 ? state.moveHistory[state.moveHistory.length - 2] : null
  const count: 1 | 2 =
    (state.mode ?? 'pvp') === 'pvai' &&
    lastMove.piece.color === aiColor &&
    prevMove !== null &&
    prevMove.piece.color !== aiColor
      ? 2
      : 1

  let current: GameState = {
    ...state,
    selectedSquare: null,
    validMoves: [],
    pendingPromotion: null,
    premove: null,
    premoveNotice: null,
  }
  for (let i = 0; i < count; i++) {
    const move = current.moveHistory[current.moveHistory.length - 1]
    current = undoMoveInState(current, move)
  }

  return {
    ...current,
    redoGroups: [...(state.redoGroups ?? []), count],
  }
}

/** Transakcijski Redo na ravni reduktorja: obnovi točno skupino (1 ali 2 polpotezi), ki jo je odstranil Undo. */
export const redoTurn = (state: GameState): GameState => {
  if (state.redoHistory.length === 0) return state

  const groups = state.redoGroups ?? []
  const requested = groups.length > 0 ? groups[groups.length - 1] : 1
  const count = Math.min(requested, state.redoHistory.length)
  const remainingGroups = groups.length > 0 ? groups.slice(0, -1) : []

  let current: GameState = {
    ...state,
    selectedSquare: null,
    validMoves: [],
    pendingPromotion: null,
    premove: null,
    premoveNotice: null,
  }
  for (let i = 0; i < count; i++) {
    const moveToRedo = current.redoHistory[current.redoHistory.length - 1]
    current = redoMoveInState(current, moveToRedo)
  }

  return {
    ...current,
    redoGroups: remainingGroups,
  }
}
