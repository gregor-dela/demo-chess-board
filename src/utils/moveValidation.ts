import { Board, ChessPiece, Square, PieceColor, CastlingRights, GameStatus } from '../types/chess'
import {
  getCoordinatesFromSquare,
  getSquareFromCoordinates,
  isValidSquare,
  isEmptySquare,
  isOpponentPiece,
  isOwnPiece,
  BOARD_SIZE,
  getPieceAtSquare
} from './board'

// Skupni dispatch generatorjev po tipu figure (brez filtra samo-šaha).
const pieceMovesFor = (
  board: Board,
  square: Square,
  piece: ChessPiece,
  castlingRights?: CastlingRights,
  enPassantTarget?: Square | null
): Square[] => {
  switch (piece.type) {
    case 'pawn':
      return getPawnMoves(board, square, piece.color, enPassantTarget)
    case 'rook':
      return getRookMoves(board, square, piece.color)
    case 'knight':
      return getKnightMoves(board, square, piece.color)
    case 'bishop':
      return getBishopMoves(board, square, piece.color)
    case 'queen':
      return getQueenMoves(board, square, piece.color)
    case 'king':
      return getKingMoves(board, square, piece.color, castlingRights)
  }
  return []
}

// Get all valid moves for a piece at a given square
export const getValidMoves = (board: Board, square: Square, color: PieceColor, castlingRights?: CastlingRights, enPassantTarget?: Square | null): Square[] => {
  if (!board) return []
  if (!isValidSquare(square)) return []

  const piece = getPieceAtSquare(board, square)
  if (!piece || piece.color !== color) return []

  const moves = pieceMovesFor(board, square, piece, castlingRights, enPassantTarget)
  // Filter out moves that would leave own king in check
  return moves.filter((to) => isMoveLegal(board, square, to, piece.color, enPassantTarget))
}

// Tactical (capture, en passant, promotion) legal targets for nodes outside check.
// Filters pseudo-legal targets before king-safety checks while preserving target order.
export const getTacticalTargets = (
  board: Board,
  from: Square,
  color: PieceColor,
  _castlingRights?: CastlingRights,
  enPassantTarget?: Square | null
): Square[] => {
  if (!board) return []
  if (!isValidSquare(from)) return []

  const piece = getPieceAtSquare(board, from)
  if (!piece || piece.color !== color) return []

  // Castling is never a capture, en passant, or promotion, so omit castlingRights
  // to skip castling check scans while preserving exact target order.
  const pseudoMoves = pieceMovesFor(board, from, piece, undefined, enPassantTarget)
  if (pseudoMoves.length === 0) return []

  const promoRow = color === 'white' ? 0 : 7
  const tactical: Square[] = []
  for (const to of pseudoMoves) {
    const [tr, tc] = getCoordinatesFromSquare(to)
    const target = board[tr][tc]
    const isCapture = !!(target && target.color !== color)
    const isPromo = piece.type === 'pawn' && tr === promoRow
    const isEp = !!(
      piece.type === 'pawn' &&
      enPassantTarget &&
      to === enPassantTarget &&
      isEnPassantMove(board, from, to, enPassantTarget)
    )
    if ((isCapture || isPromo || isEp) && isMoveLegal(board, from, to, color, enPassantTarget)) {
      tactical.push(to)
    }
  }
  return tactical
}

// Ali polje `target` napada katera koli figura barve `byColor` (brez ozira na zasedenost cilja).
const isSquareAttackedBy = (board: Board, target: Square, byColor: PieceColor): boolean => {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = board[r][c]
      if (cell && cell.color === byColor && attacksSquare(board, getSquareFromCoordinates(r, c), cell, target)) {
        return true
      }
    }
  }
  return false
}

/**
 * Psevdo-zakoniti cilji za premove: geometrija figure + pravice (rokada) + en passant,
 * BREZ filtra "bi bil moj kralj v šahu" (pozicija se bo še spremenila).
 * Pri kmetu so dovoljene tudi diagonale na še prazna polja (kot chess.com), pri vseh
 * figurah pa tudi polja lastnih figur, ki jih nasprotnik lahko ujame — tako lahko
 * vnaprej nastavimo ponovni zajem (recapture). Izvedba pozneje preveri zakonitost in
 * premove zavrže, če se pozicija ni spremenila (figura ni bila ujeta).
 */
export const getPremoveMoves = (board: Board, square: Square, color: PieceColor, castlingRights?: CastlingRights, enPassantTarget?: Square | null): Square[] => {
  const piece = getPieceAtSquare(board, square)
  if (!piece || piece.color !== color) return []

  const moves = pieceMovesFor(board, square, piece, castlingRights, enPassantTarget)

  if (piece.type === 'pawn') {
    const [row, col] = getCoordinatesFromSquare(square)
    const direction = color === 'white' ? -1 : 1
    for (const dc of [-1, 1]) {
      const diagonal = getSquareFromCoordinates(row + direction, col + dc)
      if (isValidSquare(diagonal) && isEmptySquare(board, diagonal)) {
        moves.push(diagonal)
      }
    }
  }

  // Ponovni zajem: ciljno polje trenutno zaseda lastna figura, ki jo nasprotnik lahko
  // ujame. Dovoli premove na tako polje; ob izvedbi se preveri zakonitost.
  const opponent: PieceColor = color === 'white' ? 'black' : 'white'
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const target = getSquareFromCoordinates(r, c)
      if (target === square) continue
      if (!isOwnPiece(board, target, color)) continue
      if (!attacksSquare(board, square, piece, target)) continue
      if (isSquareAttackedBy(board, target, opponent)) moves.push(target)
    }
  }

  return Array.from(new Set(moves))
}

// Pawn movement logic with en passant support
export const getPawnMoves = (board: Board, square: Square, color: PieceColor, enPassantTarget?: Square | null): Square[] => {
  const piece = getPieceAtSquare(board, square)
  if (!piece || piece.color !== color || piece.type !== 'pawn') {
    return []
  }
  
  const moves: Square[] = []
  const [row, col] = getCoordinatesFromSquare(square)
  const direction = piece.color === 'white' ? -1 : 1
  const startRow = piece.color === 'white' ? 6 : 1
  
  // Forward move
  const oneForward = getSquareFromCoordinates(row + direction, col)
  if (isValidSquare(oneForward) && isEmptySquare(board, oneForward)) {
    moves.push(oneForward)
    
    // Two squares forward from starting position
    if (row === startRow) {
      const twoForward = getSquareFromCoordinates(row + 2 * direction, col)
      if (isValidSquare(twoForward) && isEmptySquare(board, twoForward)) {
        moves.push(twoForward)
      }
    }
  }
  
  // Diagonal captures
  const captureLeft = getSquareFromCoordinates(row + direction, col - 1)
  const captureRight = getSquareFromCoordinates(row + direction, col + 1)
  
  if (isValidSquare(captureLeft) && isOpponentPiece(board, captureLeft, piece.color)) {
    moves.push(captureLeft)
  }
  
  if (isValidSquare(captureRight) && isOpponentPiece(board, captureRight, piece.color)) {
    moves.push(captureRight)
  }
  
  // En passant capture
  if (enPassantTarget) {
    const enPassantRank = piece.color === 'white' ? 3 : 4 // 5th rank for white (index 3), 4th rank for black (index 4)
    if (row === enPassantRank) {
      const [enPassantRow, enPassantCol] = getCoordinatesFromSquare(enPassantTarget)
      // Check if en passant target is diagonally adjacent
      if (enPassantRow === row + direction && Math.abs(enPassantCol - col) === 1) {
        moves.push(enPassantTarget)
      }
    }
  }
  
  return moves
}

// Sliding piece movement core (DRY for rook/bishop/queen)
export const slidingMoves = (
  board: Board,
  square: Square,
  color: PieceColor,
  directions: Array<[number, number]>
): Square[] => {
  const out: Square[] = []
  const [row, col] = getCoordinatesFromSquare(square)
  for (const [dRow, dCol] of directions) {
    for (let i = 1; i < BOARD_SIZE; i++) {
      const s = getSquareFromCoordinates(row + i * dRow, col + i * dCol)
      if (!isValidSquare(s)) break
      if (isEmptySquare(board, s)) {
        out.push(s)
        continue
      }
      if (isOpponentPiece(board, s, color)) out.push(s)
      break
    }
  }
  return out
}

// Rook movement logic
export const getRookMoves = (board: Board, square: Square, color: PieceColor): Square[] => {
  const piece = getPieceAtSquare(board, square)
  if (!piece || piece.color !== color || piece.type !== 'rook') {
    return []
  }
  return slidingMoves(board, square, piece.color, [[0, 1], [0, -1], [1, 0], [-1, 0]])
}

// Knight movement logic
export const getKnightMoves = (board: Board, square: Square, color: PieceColor): Square[] => {
  const piece = getPieceAtSquare(board, square)
  if (!piece || piece.color !== color || piece.type !== 'knight') {
    return []
  }
  
  const moves: Square[] = []
  const [row, col] = getCoordinatesFromSquare(square)
  
  // Knight moves in L-shape
  const knightMoves = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1]
  ]
  
  for (const [dRow, dCol] of knightMoves) {
    const newSquare = getSquareFromCoordinates(row + dRow, col + dCol)
    
    if (isValidSquare(newSquare) && !isOwnPiece(board, newSquare, piece.color)) {
      moves.push(newSquare)
    }
  }
  
  return moves
}

// Bishop movement logic
export const getBishopMoves = (board: Board, square: Square, color: PieceColor): Square[] => {
  const piece = getPieceAtSquare(board, square)
  if (!piece || piece.color !== color || piece.type !== 'bishop') {
    return []
  }
  return slidingMoves(board, square, piece.color, [[1, 1], [1, -1], [-1, 1], [-1, -1]])
}

// Queen movement logic (combination of rook and bishop)
export const getQueenMoves = (board: Board, square: Square, color: PieceColor): Square[] => {
  const piece = getPieceAtSquare(board, square)
  if (!piece || piece.color !== color || piece.type !== 'queen') {
    return []
  }
  return slidingMoves(
    board,
    square,
    piece.color,
    [
      [0, 1], [0, -1], [1, 0], [-1, 0], // rook directions
      [1, 1], [1, -1], [-1, 1], [-1, -1] // bishop directions
    ]
  )
}

// King movement logic with castling support
export const getKingMoves = (board: Board, square: Square, color: PieceColor, castlingRights?: CastlingRights): Square[] => {
  const piece = getPieceAtSquare(board, square)
  if (!piece || piece.color !== color || piece.type !== 'king') {
    return []
  }
  
  const moves: Square[] = []
  const [row, col] = getCoordinatesFromSquare(square)
  
  // King moves one square in any direction
  const directions = [
    [-1, -1], [-1, 0], [-1, 1],
    [0, -1],           [0, 1],
    [1, -1],  [1, 0],  [1, 1]
  ]
  
  for (const [dRow, dCol] of directions) {
    const newSquare = getSquareFromCoordinates(row + dRow, col + dCol)
    
    if (isValidSquare(newSquare) && !isOwnPiece(board, newSquare, piece.color)) {
      moves.push(newSquare)
    }
  }
  
  // Add castling moves if castling rights are provided and king hasn't moved
  if (castlingRights && !piece.hasMoved) {
    const color = piece.color
    const kingRow = color === 'white' ? 7 : 0
    const kingCol = 4 // e-file
    
    // Verify king is on starting square
    if (row === kingRow && col === kingCol) {
      // King-side castling
      if (castlingRights[color].kingSide) {
        const rookSquare = color === 'white' ? 'h1' : 'h8'
        const rook = getPieceAtSquare(board, rookSquare)
        
        if (rook && rook.type === 'rook' && rook.color === color && !rook.hasMoved) {
          // Check if squares between king and rook are empty
          const f = getSquareFromCoordinates(kingRow, 5) // f-file
          const g = getSquareFromCoordinates(kingRow, 6) // g-file
          
          if (isEmptySquare(board, f) && isEmptySquare(board, g)) {
            // Check if king doesn't move through check
            if (!isKingInCheck(board, color, square) && 
                !isKingInCheck(board, color, f) && 
                !isKingInCheck(board, color, g)) {
              moves.push(g) // King moves to g-file for king-side castling
            }
          }
        }
      }
      
      // Queen-side castling
      if (castlingRights[color].queenSide) {
        const rookSquare = color === 'white' ? 'a1' : 'a8'
        const rook = getPieceAtSquare(board, rookSquare)
        
        if (rook && rook.type === 'rook' && rook.color === color && !rook.hasMoved) {
          // Check if squares between king and rook are empty
          const b = getSquareFromCoordinates(kingRow, 1) // b-file
          const c = getSquareFromCoordinates(kingRow, 2) // c-file
          const d = getSquareFromCoordinates(kingRow, 3) // d-file
          
          if (isEmptySquare(board, b) && isEmptySquare(board, c) && isEmptySquare(board, d)) {
            // Check if king doesn't move through check
            if (!isKingInCheck(board, color, square) && 
                !isKingInCheck(board, color, d) && 
                !isKingInCheck(board, color, c)) {
              moves.push(c) // King moves to c-file for queen-side castling
            }
          }
        }
      }
    }
  }
  
  return moves
}

// Helper: locate king position for a given color
export const findKingPosition = (board: Board, color: PieceColor): Square | null => {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = board[r][c]
      if (cell && cell.type === 'king' && cell.color === color) {
        return getSquareFromCoordinates(r, c)
      }
    }
  }
  return null
}

// Is the straight/diagonal line from (fr,fc) to (tr,tc) free of pieces (endpoints excluded)?
const rayClear = (board: Board, fr: number, fc: number, tr: number, tc: number): boolean => {
  const dr = Math.sign(tr - fr)
  const dc = Math.sign(tc - fc)
  let r = fr + dr
  let c = fc + dc
  while (r !== tr || c !== tc) {
    if (board[r][c]) return false
    r += dr
    c += dc
  }
  return true
}

// CS-015 Optimization #2: direktno (brez generiranja seznamov potez) preveri,
// ali figura na `from` napada polje `target`. Bistveno hitreje od getValidMoves.
export const attacksSquare = (board: Board, from: Square, piece: ChessPiece, target: Square): boolean => {
  const [fr, fc] = getCoordinatesFromSquare(from)
  const [tr, tc] = getCoordinatesFromSquare(target)
  const dr = tr - fr
  const dc = tc - fc
  switch (piece.type) {
    case 'pawn': {
      const dir = piece.color === 'white' ? -1 : 1
      return dr === dir && Math.abs(dc) === 1
    }
    case 'knight':
      return (Math.abs(dr) === 2 && Math.abs(dc) === 1) || (Math.abs(dr) === 1 && Math.abs(dc) === 2)
    case 'king':
      return Math.max(Math.abs(dr), Math.abs(dc)) === 1
    case 'rook':
      return (dr === 0 || dc === 0) && rayClear(board, fr, fc, tr, tc)
    case 'bishop':
      return Math.abs(dr) === Math.abs(dc) && rayClear(board, fr, fc, tr, tc)
    case 'queen':
      return (dr === 0 || dc === 0 || Math.abs(dr) === Math.abs(dc)) && rayClear(board, fr, fc, tr, tc)
    default:
      return false
  }
}

// CS-016: namesto skena vseh 64 polj preverimo le napade na kraljevo polje
// (skakači, kmetje, kralj in drsni žarki). Rezultat je enak boolean, a bistveno ceneje.
const KNIGHT_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1],
]
const KING_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1],
]
const ORTHO_DIRS: ReadonlyArray<readonly [number, number]> = [[-1, 0], [1, 0], [0, -1], [0, 1]]
const DIAG_DIRS: ReadonlyArray<readonly [number, number]> = [[-1, -1], [-1, 1], [1, -1], [1, 1]]

// Determine if a king of a given color is in check
export const isKingInCheck = (board: Board, color: PieceColor, kingSquare?: Square | null): boolean => {
  const kingPos = kingSquare ?? findKingPosition(board, color)
  if (!kingPos) return false

  const [kr, kc] = getCoordinatesFromSquare(kingPos)
  const enemy: PieceColor = color === 'white' ? 'black' : 'white'

  // Knights
  for (const [dr, dc] of KNIGHT_OFFSETS) {
    const r = kr + dr
    const c = kc + dc
    if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) continue
    const p = board[r][c]
    if (p && p.color === enemy && p.type === 'knight') return true
  }

  // Pawns (a checking pawn sits where it would attack the king square)
  const pawnRow = enemy === 'white' ? kr + 1 : kr - 1
  if (pawnRow >= 0 && pawnRow < BOARD_SIZE) {
    for (const dc of [-1, 1]) {
      const c = kc + dc
      if (c < 0 || c >= BOARD_SIZE) continue
      const p = board[pawnRow][c]
      if (p && p.color === enemy && p.type === 'pawn') return true
    }
  }

  // Adjacent enemy king
  for (const [dr, dc] of KING_OFFSETS) {
    const r = kr + dr
    const c = kc + dc
    if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) continue
    const p = board[r][c]
    if (p && p.color === enemy && p.type === 'king') return true
  }

  // Sliding attackers: walk each ray to the first piece
  for (const [dr, dc] of ORTHO_DIRS) {
    let r = kr + dr
    let c = kc + dc
    while (r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE) {
      const p = board[r][c]
      if (p) {
        if (p.color === enemy && (p.type === 'rook' || p.type === 'queen')) return true
        break
      }
      r += dr
      c += dc
    }
  }
  for (const [dr, dc] of DIAG_DIRS) {
    let r = kr + dr
    let c = kc + dc
    while (r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE) {
      const p = board[r][c]
      if (p) {
        if (p.color === enemy && (p.type === 'bishop' || p.type === 'queen')) return true
        break
      }
      r += dr
      c += dc
    }
  }
  return false
}

/**
 * Whether this move checks the opponent, without cloning the board.
 * The board is restored before returning. Result matches isKingInCheck after applyEngineMove.
 */
export const moveGivesCheck = (
  board: Board,
  from: Square,
  to: Square,
  promotion: ChessPiece['type'] | undefined,
  enPassant: Square | null,
  opponent: PieceColor,
  opponentKing: Square | null
): boolean => {
  const [fr, fc] = getCoordinatesFromSquare(from)
  const [tr, tc] = getCoordinatesFromSquare(to)
  const mover = board[fr][fc]
  if (!mover) return false

  const captured = board[tr][tc]
  const isCastling = mover.type === 'king' && Math.abs(tc - fc) === 2
  const kingSide = tc > fc
  const rookFromCol = kingSide ? 7 : 0
  const rookToCol = kingSide ? 5 : 3
  const rook = isCastling ? board[fr][rookFromCol] : null
  if (rook) {
    board[fr][rookToCol] = rook
    board[fr][rookFromCol] = null
  }

  let epRow = -1
  let epCol = -1
  let epPawn: ChessPiece | null = null
  if (
    mover.type === 'pawn' &&
    enPassant &&
    isEnPassantMove(board, from, to, enPassant)
  ) {
    const [epr, epc] = getCoordinatesFromSquare(enPassant)
    epRow = mover.color === 'white' ? epr + 1 : epr - 1
    epCol = epc
    epPawn = board[epRow][epCol]
    board[epRow][epCol] = null
  }

  const willPromote =
    mover.type === 'pawn' &&
    ((mover.color === 'white' && tr === 0) || (mover.color === 'black' && tr === 7))
  board[tr][tc] = willPromote
    ? { ...mover, type: promotion ?? 'queen', hasMoved: true }
    : mover
  board[fr][fc] = null

  try {
    return isKingInCheck(board, opponent, opponentKing)
  } finally {
    board[fr][fc] = mover
    board[tr][tc] = captured
    if (epRow >= 0) board[epRow][epCol] = epPawn
    if (rook) {
      board[fr][rookFromCol] = rook
      board[fr][rookToCol] = null
    }
  }
}

// Validate that making a move does not leave own king in check
export const isMoveLegal = (board: Board, from: Square, to: Square, color: PieceColor, enPassantTarget?: Square | null): boolean => {
  const piece = getPieceAtSquare(board, from)
  if (!piece || piece.color !== color) return false
  
  // CS-016: plitvi klon (kot cloneBoard) - celice se le reassign-ajo, obstoječi
  // objekti figur se ne mutirajo, zato kopiranje celic ni potrebno.
  const temp: Board = board.map(row => row.slice())
  const [fromRow, fromCol] = getCoordinatesFromSquare(from)
  const [toRow, toCol] = getCoordinatesFromSquare(to)

  // Handle en passant capture removal in simulation
  if (enPassantTarget && piece.type === 'pawn' && isEnPassantMove(board, from, to, enPassantTarget)) {
    const [epRow, epCol] = getCoordinatesFromSquare(enPassantTarget)
    const captureRow = piece.color === 'white' ? epRow + 1 : epRow - 1
    // Remove the captured pawn from its original square
    temp[captureRow][epCol] = null
  }

  temp[toRow][toCol] = { ...piece }
  temp[fromRow][fromCol] = null
  return !isKingInCheck(temp, piece.color)
}

// New: determine if a player has any legal moves available
export const hasAnyLegalMoves = (board: Board, color: PieceColor, castlingRights?: CastlingRights, enPassantTarget?: Square | null): boolean => {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const piece = board[r][c]
      if (!piece || piece.color !== color) continue
      const from = getSquareFromCoordinates(r, c)
      const moves = getValidMoves(board, from, piece.color, castlingRights, enPassantTarget)
      if (moves.length > 0) return true
    }
  }
  return false
}

// New: checkmate detection
export const isCheckmate = (board: Board, color: PieceColor, castlingRights?: CastlingRights, enPassantTarget?: Square | null, _inCheck?: boolean): boolean => {
  const check = _inCheck ?? isKingInCheck(board, color)
  if (!check) return false
  return !hasAnyLegalMoves(board, color, castlingRights, enPassantTarget)
}

// New: stalemate detection
export const isStalemate = (board: Board, color: PieceColor, castlingRights?: CastlingRights, enPassantTarget?: Square | null, _inCheck?: boolean): boolean => {
  const check = _inCheck ?? isKingInCheck(board, color)
  if (check) return false
  return !hasAnyLegalMoves(board, color, castlingRights, enPassantTarget)
}

// FIDE dead position rule: insufficient mating material -> draw (Article 5.2.b / 9.6)
// Cases: K v K; K+B v K; K+N v K; K+B v K+B same square color bishops only
// If any pawn/rook/queen remains OR >2 minor pieces OR bishops on different colors -> NOT dead
export const isInsufficientMaterial = (board: Board): boolean => {
  const nonKings: { piece: ChessPiece; row: number; col: number }[] = []

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c]
      if (!p) continue
      if (p.type === 'king') continue
      // Pawn, rook, queen can mate (or promote) -> never dead draw by material
      if (p.type === 'pawn' || p.type === 'rook' || p.type === 'queen') return false
      nonKings.push({ piece: p, row: r, col: c })
    }
  }

  const n = nonKings.length
  if (n === 0) return true // K v K
  if (n === 1) return true // K+B v K ali K+N v K
  if (n === 2) {
    // K+B v K+B na isti barvi kvadratov -> draw
    const bishopsOnly = nonKings.every(x => x.piece.type === 'bishop')
    if (bishopsOnly) {
      const [a, b] = nonKings
      const sqColorA = (a.row + a.col) % 2 === 0 ? 'light' : 'dark'
      const sqColorB = (b.row + b.col) % 2 === 0 ? 'light' : 'dark'
      if (sqColorA === sqColorB) return true
    }
  }
  return false
}

// Centralized game status computation (active/check/checkmate/stalemate/draw)
export const computeGameStatus = (
  board: Board,
  nextToMove: PieceColor,
  castlingRights?: CastlingRights,
  enPassantTarget?: Square | null
): GameStatus => {
  if (isInsufficientMaterial(board)) return 'draw'

  const inCheck = isKingInCheck(board, nextToMove)
  const base = isCheckmate(board, nextToMove, castlingRights, enPassantTarget, inCheck)
    ? 'checkmate'
    : isStalemate(board, nextToMove, castlingRights, enPassantTarget, inCheck)
      ? 'stalemate'
      : 'active'
  return base !== 'active' ? base : (inCheck ? 'check' : 'active')
}

// En passant utility function
export const isEnPassantMove = (board: Board, from: Square, to: Square, enPassantTarget: Square | null): boolean => {
  if (!enPassantTarget || to !== enPassantTarget) return false
  
  const piece = getPieceAtSquare(board, from)
  if (!piece || piece.type !== 'pawn') return false
  
  const [fromRow, fromCol] = getCoordinatesFromSquare(from)
  const [toRow, toCol] = getCoordinatesFromSquare(to)
  const direction = piece.color === 'white' ? -1 : 1
  const enPassantRank = piece.color === 'white' ? 3 : 4
  
  // Verify pawn is on correct rank and moving diagonally
  return fromRow === enPassantRank && 
         toRow === fromRow + direction && 
         Math.abs(toCol - fromCol) === 1
}

/**
 * Vrne `target`, samo če ima stran na potezi (`turn`) vsaj eno zakonito en passant
 * potezo na to ciljno polje (upošteva tudi vezane kmete in odkrit šah na lastnega kralja).
 * Uporablja se izključno za identiteto pozicije pri ponavljanju (FIDE 9.2.3).
 */
export const effectiveEnPassant = (
  board: Board,
  turn: PieceColor,
  target: Square | null
): Square | null => {
  if (!target) return null
  const [epRow, epCol] = getCoordinatesFromSquare(target)
  const expectedEpRow = turn === 'white' ? 2 : 5
  if (epRow !== expectedEpRow) return null
  if (board[epRow][epCol] !== null) return null

  const pawnRow = turn === 'white' ? epRow + 1 : epRow - 1
  const enemy: PieceColor = turn === 'white' ? 'black' : 'white'
  const capturedPawn = board[pawnRow][epCol]
  if (!capturedPawn || capturedPawn.type !== 'pawn' || capturedPawn.color !== enemy) {
    return null
  }

  for (const dc of [-1, 1]) {
    const col = epCol + dc
    if (col < 0 || col >= BOARD_SIZE) continue
    const candidate = board[pawnRow][col]
    if (!candidate || candidate.type !== 'pawn' || candidate.color !== turn) continue
    const fromSquare = getSquareFromCoordinates(pawnRow, col)
    if (isMoveLegal(board, fromSquare, target, turn, target)) {
      return target
    }
  }

  return null
}
