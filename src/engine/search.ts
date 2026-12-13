import { Board, PieceColor, CastlingRights, Square, ChessPiece, EngineMove } from '../types/chess'
import { getValidMoves, hasAnyLegalMoves, isKingInCheck, isEnPassantMove, isInsufficientMaterial, findKingPosition } from '../utils/moveValidation'
import { evaluate, detectSimpleEndgame, pieceValues } from './evaluation'
import { applyEngineMove, generatePositionKey } from '../utils/chessUtils'
import { cloneBoard, getCoordinatesFromSquare, getSquareFromCoordinates } from '../utils/board'
import { zobristHash, TTBound, TTEntry } from './zobrist'
import { checkLimits, type SearchLimits } from './searchLimits'


function isViennaGambitPattern(board: Board): boolean {
  const pe4 = pieceAt(board, 'e4')
  const pc3 = pieceAt(board, 'c3')
  const pf4 = pieceAt(board, 'f4')
  const pe5 = pieceAt(board, 'e5')
  const nf6 = pieceAt(board, 'f6')
  return !!(pe4 && pe4.color === 'white' && pe4.type === 'pawn'
    && pe5 && pe5.color === 'black' && pe5.type === 'pawn'
    && pc3 && pc3.color === 'white' && pc3.type === 'knight'
    && nf6 && nf6.color === 'black' && nf6.type === 'knight'
    && pf4 && pf4.color === 'white' && pf4.type === 'pawn')
}

const isPawnPromotion = (piece: ChessPiece, toRow: number): boolean =>
  piece.type === 'pawn' && ((piece.color === 'white' && toRow === 0) || (piece.color === 'black' && toRow === 7))

function genMoves(board: Board, color: PieceColor, rights: CastlingRights, enPassant: Square | null): EngineMove[] {
  const moves: EngineMove[] = []
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c]
      if (!p || p.color !== color) continue
      const from = getSquareFromCoordinates(r, c)
      const valids = getValidMoves(board, from, color, rights, enPassant)
      for (const to of valids) {
        const [tr] = getCoordinatesFromSquare(to)
        moves.push(isPawnPromotion(p, tr) ? { from, to, promotion: 'queen' } : { from, to })
      }
    }
  }
  return moves
}

function genCaptureMoves(board: Board, color: PieceColor, rights: CastlingRights, enPassant: Square | null): EngineMove[] {
  const moves: EngineMove[] = []
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c]
      if (!p || p.color !== color) continue
      const from = getSquareFromCoordinates(r, c)
      const valids = getValidMoves(board, from, color, rights, enPassant)
      for (const to of valids) {
        const [tr, tc] = getCoordinatesFromSquare(to)
        const target = board[tr][tc]
        const promo = isPawnPromotion(p, tr)
        if ((target && target.color !== color) || (enPassant && isEnPassantMove(board, from, to, enPassant)) || promo) {
          moves.push(promo ? { from, to, promotion: 'queen' } : { from, to })
        }
      }
    }
  }
  return moves
}

// CS-015 Optimization #2: zgradi attack map enkrat na node in ga reuse-aj za SEE,
// namesto ponovnega skeniranja vseh figur pri vsakem zajemu.
function buildAttackerMap(board: Board, color: PieceColor, rights: CastlingRights, enPassant: Square | null): Map<Square, Array<{ from: Square, val: number }>> {
  const map = new Map<Square, Array<{ from: Square, val: number }>>()
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c]
      if (!p || p.color !== color) continue
      const from = getSquareFromCoordinates(r, c)
      const val = pieceValues[p.type]
      for (const to of getValidMoves(board, from, color, rights, enPassant)) {
        const arr = map.get(to)
        if (arr) arr.push({ from, val })
        else map.set(to, [{ from, val }])
      }
    }
  }
  for (const arr of map.values()) arr.sort((a, b) => a.val - b.val)
  return map
}

function attackersToSquare(board: Board, square: Square, color: PieceColor, rights: CastlingRights, enPassant: Square | null): Array<{ from: Square, val: number }> {
  return buildAttackerMap(board, color, rights, enPassant).get(square) ?? []
}

function seeGain(board: Board, from: Square, to: Square, turn: PieceColor, rights: CastlingRights, enPassant: Square | null, oppAttackerMap?: Map<Square, Array<{ from: Square, val: number }>>): number {
  const [tr, tc] = getCoordinatesFromSquare(to)
  const captured = board[tr][tc]
  if (!captured) return 0
  const [fr, fc] = getCoordinatesFromSquare(from)
  const mover = board[fr][fc]!
  const base = pieceValues[captured.type] - pieceValues[mover.type]
  const opp = turn === 'white' ? 'black' : 'white'
  const oppAttackers = oppAttackerMap ? (oppAttackerMap.get(to) ?? []) : attackersToSquare(board, to, opp, rights, enPassant)
  if (oppAttackers.length === 0) return base
  // subtract cheapest recapture value (approximate SEE)
  return base - oppAttackers[0].val
}

const MATE = 100000
const MATE_THRESHOLD = 90000
const INF = 1000000000
let killers: Record<number, EngineMove[]> = {}
let history: Map<string, number> = new Map()

/** Pretvori oceno v obliko, relativno na trenutno vozlišče (za shranjevanje v TT). */
export function scoreToTable(score: number, ply: number): number {
  if (score > MATE_THRESHOLD) return score + ply
  if (score < -MATE_THRESHOLD) return score - ply
  return score
}

/** Pretvori oceno iz TT nazaj na trenutno globino `ply` (inverz `scoreToTable`). */
export function scoreFromTable(score: number, ply: number): number {
  if (score > MATE_THRESHOLD) return score - ply
  if (score < -MATE_THRESHOLD) return score + ply
  return score
}

export function resetSearchGlobals(): void {
  killers = {}
  history = new Map()
}

function historyKey(m: EngineMove, color: PieceColor) {
  return m.promotion ? `${color}:${m.from}->${m.to}=${m.promotion}` : `${color}:${m.from}->${m.to}`
}

export interface RepetitionContext {
  history: Record<string, number>
  path: Map<string, number>
  rootToken?: number
  synthetic?: boolean
}

function hasNonPawnMaterial(board: Board, color: PieceColor): boolean {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c]
      if (p && p.color === color && p.type !== 'king' && p.type !== 'pawn') {
        return true
      }
    }
  }
  return false
}

function formatMapEntries(map: Map<string, number>): string {
  if (map.size === 0) return ''
  return Array.from(map.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join(',')
}

function drawContextKey(repCtx?: RepetitionContext): string {
  if (!repCtx) return ''
  const prefix = repCtx.synthetic ? 'null:' : ''
  const pathSig = formatMapEntries(repCtx.path)
  if (repCtx.rootToken !== undefined) {
    return pathSig ? `${prefix}r:${repCtx.rootToken}|${pathSig}` : `${prefix}r:${repCtx.rootToken}`
  }
  const histEntries = Object.entries(repCtx.history)
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join(',')
  return `${prefix}h:${histEntries}|${pathSig}`
}

export function isRepetitionDraw(key: string, context: RepetitionContext): boolean {
  return (context.history[key] || 0) + (context.path.get(key) || 0) >= 2
}

const drawOrMateAtBoundary = (
  board: Board,
  turn: PieceColor,
  rights: CastlingRights,
  enPassant: Square | null,
  ply: number
): { score: number } => {
  if (isKingInCheck(board, turn) && !hasAnyLegalMoves(board, turn, rights, enPassant)) {
    return { score: -(MATE - ply) }
  }
  return { score: 0 }
}

export function reductionForMove(depth: number, index: number, tactical: boolean): number {
  if (depth >= 4 && index > 6 && !tactical) return 2
  return 0
}

export function search(board: Board, turn: PieceColor, rights: CastlingRights, enPassant: Square | null, depth: number, alpha: number, beta: number, tt?: Map<bigint, TTEntry>, ply: number = 0, halfMoveClock: number = 0, repCtx?: RepetitionContext, limits?: SearchLimits, moveIndex?: number): { score: number, move?: EngineMove } {
  checkLimits(limits)
  // 50-move rule: mate takes precedence over draw at half-move 100
  if (halfMoveClock >= 100) {
    return drawOrMateAtBoundary(board, turn, rights, enPassant, ply)
  }
  let result: { score: number, move?: EngineMove }
  if (repCtx && ply > 0) {
    const posKey = generatePositionKey(board, turn, rights, enPassant)
    // Threefold repetition: draw when this position has already occurred twice
    // (root at ply 0 is already counted in repCtx.history and is not added to path).
    if (isRepetitionDraw(posKey, repCtx)) {
      return drawOrMateAtBoundary(board, turn, rights, enPassant, ply)
    }
    repCtx.path.set(posKey, (repCtx.path.get(posKey) || 0) + 1)
    try {
      result = searchNode(board, turn, rights, enPassant, depth, alpha, beta, tt, ply, halfMoveClock, repCtx, limits, moveIndex)
    } finally {
      const remaining = (repCtx.path.get(posKey) || 1) - 1
      if (remaining <= 0) repCtx.path.delete(posKey)
      else repCtx.path.set(posKey, remaining)
    }
  } else {
    result = searchNode(board, turn, rights, enPassant, depth, alpha, beta, tt, ply, halfMoveClock, repCtx, limits, moveIndex)
  }
  // Normalize a negated zero (-0) to +0 so draw scores compare equal
  return result.score === 0 ? { score: 0, move: result.move } : result
}

function searchNode(board: Board, turn: PieceColor, rights: CastlingRights, enPassant: Square | null, depth: number, alpha: number, beta: number, tt?: Map<bigint, TTEntry>, ply: number = 0, halfMoveClock: number = 0, repCtx?: RepetitionContext, limits?: SearchLimits, moveIndex?: number): { score: number, move?: EngineMove } {
  checkLimits(limits)
  if (limits?.stats) limits.stats.nodes++
  alpha = Math.max(alpha, -INF)
  beta = Math.min(beta, INF)
  const origAlpha = alpha
  const origBeta = beta
  limits?.onNode?.({
    ply,
    depth,
    enPassant,
    alpha,
    beta,
    isNullMove: Boolean(repCtx?.synthetic),
    moveIndex,
  })
  if (isInsufficientMaterial(board)) return { score: 0 }
  const inCheck = isKingInCheck(board, turn)
  if (inCheck) depth = Math.max(0, depth + 1)
  if (depth === 0) {
    return quiescenceNode(board, turn, rights, enPassant, alpha, beta, halfMoveClock, ply, repCtx, limits)
  }
  const key = zobristHash(board, turn, rights, enPassant)
  const ctxKey = drawContextKey(repCtx)
  const ttEntry = tt?.get(key)
  if (ttEntry) {
    // CS-015 Optimization #3: terminalnost (mat/pat) je odvisna le od pozicije,
    // zato jo vrnemo takoj ne glede na depth; score se izračuna iz trenutnega ply.
    if (ttEntry.terminal) return { score: inCheck ? -(MATE - ply) : 0 }
    if (
      ttEntry.depth >= depth &&
      ttEntry.halfMoveClock === halfMoveClock &&
      ttEntry.drawContext === ctxKey
    ) {
      const ttScore = scoreFromTable(ttEntry.score, ply)
      if (ttEntry.bound === 'exact') return { score: ttScore, move: ttEntry.move }
      if (ttEntry.bound === 'lower' && ttScore >= beta) return { score: ttScore, move: ttEntry.move }
      if (ttEntry.bound === 'upper' && ttScore <= alpha) return { score: ttScore, move: ttEntry.move }
    }
  }
  if (
    !inCheck &&
    !repCtx?.synthetic &&
    depth >= 3 &&
    halfMoveClock < 98 &&
    detectSimpleEndgame(board).kind === 'none' &&
    hasNonPawnMaterial(board, turn)
  ) {
    checkLimits(limits)
    const R = depth >= 5 ? 2 : 1
    const nullTurn = turn === 'white' ? 'black' : 'white'
    const nullRepCtx: RepetitionContext = {
      history: repCtx ? { ...repCtx.history } : {},
      path: repCtx ? new Map(repCtx.path) : new Map(),
      rootToken: repCtx?.rootToken,
      synthetic: true,
    }
    const nullRes = search(board, nullTurn, rights, null, depth - 1 - R, -beta, -beta + 1, tt, ply + 1, halfMoveClock, nullRepCtx, limits)
    const nullScore = -nullRes.score
    if (nullScore >= beta) {
      return { score: beta }
    }
  }
  const moves = genMoves(board, turn, rights, enPassant)
  if (moves.length === 0) {
    if (tt) tt.set(key, { depth, score: 0, terminal: true })
    return inCheck ? { score: -(MATE - ply) } : { score: 0 }
  }
  const pvMove = ttEntry?.move
  // CS-015 Optimization #2: attack map nasprotnika zgradimo največ enkrat na node
  const oppColor = turn === 'white' ? 'black' : 'white'
  const oppKingSquare = findKingPosition(board, oppColor)
  let oppAttackerMap: Map<Square, Array<{ from: Square, val: number }>> | undefined
  const ordered = moves.map(m => {
    checkLimits(limits)
    const [tr, tc] = getCoordinatesFromSquare(m.to)
    const target = board[tr][tc]
    let base = 0
    if (target) {
      if (!oppAttackerMap) {
        if (limits?.stats) limits.stats.defenderMaps++
        oppAttackerMap = buildAttackerMap(board, oppColor, rights, enPassant)
      }
      base = 1000 + seeGain(board, m.from, m.to, turn, rights, enPassant, oppAttackerMap)
    }
    const hist = history.get(historyKey(m, turn)) || 0
    const kill = (killers[depth] || []).some(k => k.from === m.from && k.to === m.to && k.promotion === m.promotion) ? 500 : 0
    const promoBonus = m.promotion ? pieceValues[m.promotion] - pieceValues.pawn : 0
    if (limits?.stats) limits.stats.orderingApplications++
    const appliedBoard = applyEngineMove(board, m.from, m.to, rights, enPassant, {
      applyPromotion: true,
      promotionPiece: m.promotion ?? 'queen',
    })?.board ?? cloneBoard(board)
    // Nasprotnikov kralj se med našo potezo ne premakne → uporabimo znano polje (brez skena)
    const givesCheck = isKingInCheck(appliedBoard, oppColor, oppKingSquare)
    const checkBonus = givesCheck ? 300 : 0
    const pv = pvMove && pvMove.from === m.from && pvMove.to === m.to && pvMove.promotion === m.promotion ? 2000 : 0
    const friedLiverPenalty = (turn === 'black' && m.from === 'f6' && m.to === 'd5' && isFriedLiverPattern(board)) ? -5000 : 0
    const viennaPenalty = (turn === 'black' && m.from === 'f8' && m.to === 'b4' && isViennaGambitPattern(board)) ? -1500 : 0
    const viennaBoost = (turn === 'black' && m.from === 'd7' && m.to === 'd5' && isViennaGambitPattern(board)) ? 1500 : 0
    return { m, givesCheck, score: base + promoBonus + hist + kill + checkBonus + pv + friedLiverPenalty + viennaPenalty + viennaBoost }
  })
  ordered.sort((A, B) => (B.score - A.score))
  let best: { score: number, move?: EngineMove } = { score: -Infinity }
  let first = true
  for (let i = 0; i < ordered.length; i++) {
    checkLimits(limits)
    const { m, givesCheck } = ordered[i]
    if (limits?.stats) limits.stats.searchedApplications++
    const applied = applyEngineMove(board, m.from, m.to, rights, enPassant, {
      applyPromotion: true,
      promotionPiece: m.promotion ?? 'queen',
    })
    if (!applied) continue
    const nextTurn = turn === 'white' ? 'black' : 'white'
    const [mr, mc] = getCoordinatesFromSquare(m.from)
    const movingPiece = board[mr][mc]
    const isPawnMove = !!(movingPiece && movingPiece.type === 'pawn')
    const nextClock = (applied.captured || isPawnMove) ? 0 : halfMoveClock + 1
    if (!first) {
      const tactical = inCheck || !!applied.captured || !!m.promotion || givesCheck
      const reduction = limits?.disableLmr ? 0 : reductionForMove(depth, i, tactical)
      let score: number
      if (reduction > 0) {
        const reducedDepth = Math.max(0, depth - 1 - reduction)
        const reduced = search(applied.board, nextTurn, applied.nextRights, applied.nextEnPassant, reducedDepth, -alpha - 1, -alpha, tt, ply + 1, nextClock, repCtx, limits, i)
        score = -reduced.score
        if (score > alpha) {
          checkLimits(limits)
          const verified = search(applied.board, nextTurn, applied.nextRights, applied.nextEnPassant, depth - 1, -alpha - 1, -alpha, tt, ply + 1, nextClock, repCtx, limits, i)
          score = -verified.score
        }
      } else {
        const pvs = search(applied.board, nextTurn, applied.nextRights, applied.nextEnPassant, depth - 1, -alpha - 1, -alpha, tt, ply + 1, nextClock, repCtx, limits, i)
        score = -pvs.score
      }
      if (score > alpha && score < beta) {
        checkLimits(limits)
        const full = search(applied.board, nextTurn, applied.nextRights, applied.nextEnPassant, depth - 1, -beta, -alpha, tt, ply + 1, nextClock, repCtx, limits, i)
        score = -full.score
      }
      if (score > best.score) best = { score, move: m }
      if (score > alpha) {
        alpha = score
        killers[depth] = [m, ...((killers[depth] || []).filter(k => k.from !== m.from || k.to !== m.to)).slice(0, 1)]
        history.set(historyKey(m, turn), (history.get(historyKey(m, turn)) || 0) + depth * depth)
      }
      if (alpha >= beta) break
      continue
    }
    const res = search(applied.board, nextTurn, applied.nextRights, applied.nextEnPassant, depth - 1, -beta, -alpha, tt, ply + 1, nextClock, repCtx, limits, i)
    const score = -res.score
    if (score > best.score) best = { score, move: m }
    if (score > alpha) alpha = score
    if (alpha >= beta) break
    first = false
  }
  if (tt) {
    const bound: TTBound =
      best.score <= origAlpha ? 'upper' : best.score >= origBeta ? 'lower' : 'exact'
    tt.set(key, {
      depth,
      score: scoreToTable(best.score, ply),
      bound,
      move: best.move,
      halfMoveClock,
      drawContext: ctxKey,
    })
  }
  return best
}

export function quiescence(
  board: Board,
  turn: PieceColor,
  rights: CastlingRights,
  enPassant: Square | null,
  alpha: number,
  beta: number,
  halfMoveClock: number = 0,
  ply: number = 0,
  repCtx?: RepetitionContext,
  limits?: SearchLimits
): { score: number } {
  checkLimits(limits)
  // 50-move rule tudi v quiescence (mat ima prednost pred remijem)
  if (halfMoveClock >= 100) {
    return drawOrMateAtBoundary(board, turn, rights, enPassant, ply)
  }
  let result: { score: number }
  if (repCtx && ply > 0) {
    const posKey = generatePositionKey(board, turn, rights, enPassant)
    if (isRepetitionDraw(posKey, repCtx)) {
      return drawOrMateAtBoundary(board, turn, rights, enPassant, ply)
    }
    repCtx.path.set(posKey, (repCtx.path.get(posKey) || 0) + 1)
    try {
      result = quiescenceNode(board, turn, rights, enPassant, alpha, beta, halfMoveClock, ply, repCtx, limits)
    } finally {
      const remaining = (repCtx.path.get(posKey) || 1) - 1
      if (remaining <= 0) repCtx.path.delete(posKey)
      else repCtx.path.set(posKey, remaining)
    }
  } else {
    result = quiescenceNode(board, turn, rights, enPassant, alpha, beta, halfMoveClock, ply, repCtx, limits)
  }
  return result.score === 0 ? { score: 0 } : result
}

function quiescenceNode(
  board: Board,
  turn: PieceColor,
  rights: CastlingRights,
  enPassant: Square | null,
  alpha: number,
  beta: number,
  halfMoveClock: number,
  ply: number,
  repCtx?: RepetitionContext,
  limits?: SearchLimits
): { score: number } {
  checkLimits(limits)
  if (limits?.stats) limits.stats.qNodes++
  alpha = Math.max(alpha, -INF)
  beta = Math.min(beta, INF)
  if (isInsufficientMaterial(board)) return { score: 0 }

  const inCheck = isKingInCheck(board, turn)
  if (inCheck) {
    const evasions = genMoves(board, turn, rights, enPassant)
    if (evasions.length === 0) {
      return { score: -(MATE - ply) }
    }
    for (const m of evasions) {
      checkLimits(limits)
      if (limits?.stats) limits.stats.searchedApplications++
      const applied = applyEngineMove(board, m.from, m.to, rights, enPassant, {
        applyPromotion: true,
        promotionPiece: m.promotion ?? 'queen',
      })
      if (!applied) continue
      const nextTurn = turn === 'white' ? 'black' : 'white'
      const nextClock = (applied.captured || applied.moved.type === 'pawn') ? 0 : halfMoveClock + 1
      const score = -quiescence(
        applied.board,
        nextTurn,
        applied.nextRights,
        applied.nextEnPassant,
        -beta,
        -alpha,
        nextClock,
        ply + 1,
        repCtx,
        limits
      ).score
      if (score >= beta) return { score: beta }
      if (score > alpha) alpha = score
    }
    return { score: alpha }
  }

  if (!hasAnyLegalMoves(board, turn, rights, enPassant)) {
    return { score: 0 }
  }

  if (limits?.stats) limits.stats.evaluations++
  const standPat = evaluate(board, turn, halfMoveClock)
  if (standPat >= beta) return { score: beta }
  if (alpha < standPat) alpha = standPat
  const caps = genCaptureMoves(board, turn, rights, enPassant)
  for (const m of caps) {
    checkLimits(limits)
    if (limits?.stats) limits.stats.searchedApplications++
    const applied = applyEngineMove(board, m.from, m.to, rights, enPassant, {
      applyPromotion: true,
      promotionPiece: m.promotion ?? 'queen',
    })
    if (!applied) continue
    const nextTurn = turn === 'white' ? 'black' : 'white'
    const nextClock = (applied.captured || applied.moved.type === 'pawn') ? 0 : halfMoveClock + 1
    const score = -quiescence(
      applied.board,
      nextTurn,
      applied.nextRights,
      applied.nextEnPassant,
      -beta,
      -alpha,
      nextClock,
      ply + 1,
      repCtx,
      limits
    ).score
    if (score >= beta) return { score: beta }
    if (score > alpha) alpha = score
  }
  return { score: alpha }
}
function sqToRC(sq: Square): [number, number] {
  return getCoordinatesFromSquare(sq)
}

function pieceAt(board: Board, sq: Square): ChessPiece | null {
  const [r, c] = sqToRC(sq)
  return board[r][c]
}

/**
 * Rekonstruira principal variation tako, da sledi najboljšim potezam iz transpozicijske
 * tabele od korenske pozicije. Ustavi se ob manjkajočem vnosu, neveljavni potezi,
 * ponovljeni poziciji ali ko doseže `maxLength`. Vrne zaporedje koordinatnih potez.
 */
export function extractPrincipalVariation(
  board: Board,
  turn: PieceColor,
  rights: CastlingRights,
  enPassant: Square | null,
  tt: Map<bigint, TTEntry>,
  maxLength: number = 8
): EngineMove[] {
  const line: EngineMove[] = []
  const seen = new Set<string>()
  let b = board
  let t = turn
  let r = rights
  let ep = enPassant
  for (let i = 0; i < maxLength; i++) {
    const key = zobristHash(b, t, r, ep)
    const keyStr = key.toString()
    if (seen.has(keyStr)) break
    seen.add(keyStr)
    const entry = tt.get(key)
    if (!entry || !entry.move) break
    const applied = applyEngineMove(b, entry.move.from, entry.move.to, r, ep, {
      applyPromotion: true,
      promotionPiece: entry.move.promotion ?? 'queen',
    })
    if (!applied) break
    line.push(entry.move)
    b = applied.board
    t = t === 'white' ? 'black' : 'white'
    r = applied.nextRights
    ep = applied.nextEnPassant
  }
  return line
}

function isFriedLiverPattern(board: Board): boolean {
  const wg5 = pieceAt(board, 'g5')
  const wc4 = pieceAt(board, 'c4')
  const bf6 = pieceAt(board, 'f6')
  const wd5 = pieceAt(board, 'd5')
  return !!(wg5 && wg5.color === 'white' && wg5.type === 'knight'
    && wc4 && wc4.color === 'white' && wc4.type === 'bishop'
    && bf6 && bf6.color === 'black' && bf6.type === 'knight'
    && wd5 && wd5.color === 'white' && wd5.type === 'pawn')
}
