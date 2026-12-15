import type { Board, GameStatus, Move, PieceColor } from '../types/chess'
import { evaluate } from '../engine/evaluation'
import { MATE, MATE_THRESHOLD } from '../engine/mate'

const CENTIPAWN_PER_PERCENT = 10
const OPEN_BAR_MIN = 1
const OPEN_BAR_MAX = 99
const QUIET_AXIS_CP = 200

export interface EvalPoint {
  moveNumber: number
  notation: string
  evalCp: number
  prevEvalCp: number
}

export interface EvalBarModel {
  whitePercent: number
  label: string
  /** Statična ali iskalna ocena v centipawnih z vidika belih. Orientacija je ne spremeni. */
  scoreCp: number
}

function isMateScore(whiteCp: number): boolean {
  return Math.abs(whiteCp) > MATE_THRESHOLD
}

function mateDistance(whiteCp: number): number | null {
  if (!isMateScore(whiteCp)) return null
  const plies = MATE - Math.abs(whiteCp)
  if (plies < 1) return null
  return Math.ceil(plies / 2)
}

export function evalBarWhitePercent(whiteCp: number): number {
  if (isMateScore(whiteCp)) return whiteCp > 0 ? OPEN_BAR_MAX : OPEN_BAR_MIN
  const linear = 50 + whiteCp / CENTIPAWN_PER_PERCENT
  if (linear >= OPEN_BAR_MAX) return OPEN_BAR_MAX
  if (linear <= OPEN_BAR_MIN) return OPEN_BAR_MIN
  return linear
}

export function formatEvalPawns(whiteCp: number): string {
  if (isMateScore(whiteCp)) {
    const distance = mateDistance(whiteCp)
    const body = distance == null ? 'M' : `M${distance}`
    return whiteCp > 0 ? `+${body}` : `-${body}`
  }
  if (whiteCp === 0) return '0.00'
  const value = (whiteCp / 100).toFixed(2)
  return whiteCp > 0 ? `+${value}` : value
}

export function formatAxisPawns(cp: number): string {
  const pawns = cp / 100
  const abs = Math.abs(pawns)
  const body = Number.isInteger(abs) ? String(abs) : abs.toFixed(2)
  if (cp > 0) return `+${body}`
  if (cp < 0) return `-${body}`
  return '0'
}

export function evalBarModel(args: {
  whiteCp: number
  status: GameStatus
  sideToMove: PieceColor
}): EvalBarModel {
  if (args.status === 'checkmate') {
    const whiteWins = args.sideToMove === 'black'
    return {
      whitePercent: whiteWins ? 100 : 0,
      label: whiteWins ? 'White wins' : 'Black wins',
      scoreCp: args.whiteCp,
    }
  }
  if (args.status === 'stalemate' || args.status === 'draw') {
    return { whitePercent: 50, label: 'Draw', scoreCp: args.whiteCp }
  }
  return {
    whitePercent: evalBarWhitePercent(args.whiteCp),
    label: formatEvalPawns(args.whiteCp),
    scoreCp: args.whiteCp,
  }
}

export function staticEvalWhiteCp(board: Board, turn: PieceColor, halfMoveClock = 0): number {
  const sideToMoveScore = evaluate(board, turn, halfMoveClock)
  if (turn === 'white') return sideToMoveScore
  return -sideToMoveScore
}

export function formatEvalTooltip(point: EvalPoint): string {
  const delta = point.evalCp - point.prevEvalCp
  return `Move ${point.moveNumber}: ${point.notation} — eval ${formatEvalPawns(point.prevEvalCp)} → ${formatEvalPawns(point.evalCp)} (change ${formatEvalPawns(delta)})`
}

export function evalGraphDomain(points: readonly { evalCp: number }[]): { min: number; max: number } {
  let min = -QUIET_AXIS_CP
  let max = QUIET_AXIS_CP
  for (const point of points) {
    if (point.evalCp < min) min = point.evalCp
    if (point.evalCp > max) max = point.evalCp
  }
  return { min, max }
}

export function evalPointsFromHistory(history: readonly Move[], startCp: number): EvalPoint[] {
  const points: EvalPoint[] = []
  let prev = startCp
  history.forEach((move, index) => {
    if (typeof move.evalCp !== 'number') return
    points.push({
      moveNumber: index + 1,
      notation: move.notation,
      evalCp: move.evalCp,
      prevEvalCp: prev,
    })
    prev = move.evalCp
  })
  return points
}
