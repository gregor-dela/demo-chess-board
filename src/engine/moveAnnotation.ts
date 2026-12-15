import type { MoveAnnotation } from '../types/chess'

export type { MoveAnnotation }

/** Pragovi izgube v kmetih, z vidika strani, ki je potezo odigrala. */
export const MOVE_ANNOTATION_THRESHOLDS = {
  best: 0.1,
  good: 0.3,
  inaccuracy: 0.8,
  mistake: 2,
} as const

const PAWN_CP = 100
const MATE_SCORE_CP = 90000
const BRILLIANT_IMPROVEMENT_CP = 200

export interface MoveAnnotationInput {
  source: 'book' | 'fallback' | 'search'
  /** Centipawni z vidika strani na potezi. Pri book/fallback se ne uporabijo. */
  bestScoreCp?: number
  playedScoreCp?: number
  /** Ali je odigrana poteza najboljša. Brez tega polja Brilliant počaka. */
  playedIsBest?: boolean
  /** Poteza takoj matira nasprotnika. */
  deliveredMate?: boolean
  /** Iskalna ocena odigrane poteze minus statična ocena pozicije pred potezo. */
  improvementCp?: number
}

export interface MoveAnnotationPresentation {
  glyph: string
  name: string
}

const PRESENTATION: Record<MoveAnnotation, MoveAnnotationPresentation> = {
  brilliant: { glyph: '⭐', name: 'Brilliant' },
  best: { glyph: '✅', name: 'Best' },
  good: { glyph: '✅', name: 'Good' },
  inaccuracy: { glyph: '⚠️', name: 'Inaccuracy' },
  mistake: { glyph: '❌', name: 'Mistake' },
  blunder: { glyph: '💀', name: 'Blunder' },
  book: { glyph: '⟳', name: 'Book' },
}

const isMateScore = (scoreCp: number): boolean => Math.abs(scoreCp) >= MATE_SCORE_CP

const classifyMateScores = (
  best: number,
  played: number,
  playedIsBest: boolean | undefined
): MoveAnnotation => {
  const bestWins = best >= MATE_SCORE_CP
  const bestLoses = best <= -MATE_SCORE_CP
  const playedWins = played >= MATE_SCORE_CP
  const playedLoses = played <= -MATE_SCORE_CP

  if (playedLoses && !bestLoses) return 'blunder'
  if (bestWins && !playedWins) return 'blunder'
  if (playedWins && playedIsBest === false) return 'brilliant'
  if (bestLoses && playedLoses && playedIsBest === false) return 'mistake'
  return 'best'
}

const classifyPawnLoss = (input: MoveAnnotationInput, best: number, played: number): MoveAnnotation => {
  const pawnLoss = Math.max(0, (best - played) / PAWN_CP)
  const ranked = input.playedIsBest !== undefined
  if (
    ranked &&
    input.playedIsBest === false &&
    pawnLoss < MOVE_ANNOTATION_THRESHOLDS.best &&
    (input.improvementCp ?? 0) >= BRILLIANT_IMPROVEMENT_CP
  ) {
    return 'brilliant'
  }
  if (pawnLoss < MOVE_ANNOTATION_THRESHOLDS.best) return 'best'
  if (pawnLoss < MOVE_ANNOTATION_THRESHOLDS.good) return 'good'
  if (pawnLoss < MOVE_ANNOTATION_THRESHOLDS.inaccuracy) return 'inaccuracy'
  if (pawnLoss <= MOVE_ANNOTATION_THRESHOLDS.mistake) return 'mistake'
  return 'blunder'
}

export function classifyMoveAnnotation(input: MoveAnnotationInput): MoveAnnotation | null {
  if (input.source === 'book') return 'book'
  if (input.source === 'fallback') return null
  if (input.deliveredMate) return 'brilliant'

  const best = input.bestScoreCp
  const played = input.playedScoreCp
  if (best === undefined || played === undefined) return null

  if (isMateScore(best) || isMateScore(played)) {
    return classifyMateScores(best, played, input.playedIsBest)
  }
  return classifyPawnLoss(input, best, played)
}

export function moveAnnotationLabel(annotation: MoveAnnotation): MoveAnnotationPresentation {
  return PRESENTATION[annotation]
}
