import { describe, expect, test } from 'vitest'
import {
  MOVE_ANNOTATION_THRESHOLDS,
  classifyMoveAnnotation,
  moveAnnotationLabel,
} from '../moveAnnotation'

describe('classifyMoveAnnotation', () => {
  test('opening-book replies are Book and are left out of the loss', () => {
    expect(classifyMoveAnnotation({
      source: 'book',
      bestScoreCp: 0,
      playedScoreCp: 0,
      playedIsBest: false,
      deliveredMate: true,
    })).toBe('book')
  })

  test('fallback replies store a placeholder score and are left out of the loss', () => {
    expect(classifyMoveAnnotation({
      source: 'fallback',
      bestScoreCp: 0,
      playedScoreCp: -900,
      playedIsBest: false,
    })).toBeNull()
  })

  test('a played move within 0.1 pawns of the best move is Best', () => {
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 40,
      playedScoreCp: 40,
      playedIsBest: true,
    })).toBe('best')
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 40,
      playedScoreCp: 31,
      playedIsBest: false,
    })).toBe('best')
  })

  test('a loss of 0.1 pawns up to but not including 0.3 is Good', () => {
    expect(MOVE_ANNOTATION_THRESHOLDS.best).toBe(0.1)
    expect(MOVE_ANNOTATION_THRESHOLDS.good).toBe(0.3)
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 30,
      playedScoreCp: 20,
      playedIsBest: false,
    })).toBe('good')
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 30,
      playedScoreCp: 1,
      playedIsBest: false,
    })).toBe('good')
  })

  test('a loss of 0.3 pawns up to but not including 0.8 is Inaccuracy', () => {
    expect(MOVE_ANNOTATION_THRESHOLDS.inaccuracy).toBe(0.8)
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 80,
      playedScoreCp: 50,
      playedIsBest: false,
    })).toBe('inaccuracy')
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 80,
      playedScoreCp: 1,
      playedIsBest: false,
    })).toBe('inaccuracy')
  })

  test('a loss of 0.8 pawns through 2.0 pawns is Mistake', () => {
    expect(MOVE_ANNOTATION_THRESHOLDS.mistake).toBe(2)
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 100,
      playedScoreCp: 20,
      playedIsBest: false,
    })).toBe('mistake')
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 200,
      playedScoreCp: 0,
      playedIsBest: false,
    })).toBe('mistake')
  })

  test('a loss above 2.0 pawns is Blunder', () => {
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 50,
      playedScoreCp: -151,
      playedIsBest: false,
    })).toBe('blunder')
  })

  test('delivering checkmate is Brilliant from the result, not from a centipawn gap', () => {
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 100000,
      playedScoreCp: 99999,
      playedIsBest: true,
      deliveredMate: true,
    })).toBe('brilliant')
  })

  test('a forced mate that is not the best move is Brilliant once alternatives are ranked', () => {
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 99999,
      playedScoreCp: 99997,
      playedIsBest: false,
    })).toBe('brilliant')
  })

  test('a near-best move that improves the position by at least 2.0 pawns and is not top-1 is Brilliant', () => {
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 250,
      playedScoreCp: 245,
      playedIsBest: false,
      improvementCp: 200,
    })).toBe('brilliant')
  })

  test('the same near-best improvement is Best when the move is top-1', () => {
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 250,
      playedScoreCp: 250,
      playedIsBest: true,
      improvementCp: 400,
    })).toBe('best')
  })

  test('Brilliant waits when the search cannot rank the played move against alternatives', () => {
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 250,
      playedScoreCp: 245,
      improvementCp: 400,
    })).toBe('best')
  })

  test('allowing a forced mate is Blunder from the mate result, not from the centipawn gap', () => {
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 30,
      playedScoreCp: -99998,
      playedIsBest: false,
    })).toBe('blunder')
  })

  test('missing a forced mate is Blunder from the mate result, not from the centipawn gap', () => {
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: 99999,
      playedScoreCp: 80,
      playedIsBest: false,
    })).toBe('blunder')
  })

  test('two losing mates do not become a blunder from the mate-score gap', () => {
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: -99990,
      playedScoreCp: -99998,
      playedIsBest: true,
    })).toBe('best')
    expect(classifyMoveAnnotation({
      source: 'search',
      bestScoreCp: -99990,
      playedScoreCp: -99998,
      playedIsBest: false,
    })).toBe('mistake')
  })

  test('labels shown beside a move are not the PGN suffix', () => {
    expect(moveAnnotationLabel('brilliant')).toEqual({ glyph: '⭐', name: 'Brilliant' })
    expect(moveAnnotationLabel('best')).toEqual({ glyph: '✅', name: 'Best' })
    expect(moveAnnotationLabel('good')).toEqual({ glyph: '✅', name: 'Good' })
    expect(moveAnnotationLabel('inaccuracy')).toEqual({ glyph: '⚠️', name: 'Inaccuracy' })
    expect(moveAnnotationLabel('mistake')).toEqual({ glyph: '❌', name: 'Mistake' })
    expect(moveAnnotationLabel('blunder')).toEqual({ glyph: '💀', name: 'Blunder' })
    expect(moveAnnotationLabel('book')).toEqual({ glyph: '⟳', name: 'Book' })
    expect(moveAnnotationLabel('inaccuracy').name).not.toContain('?!')
  })
})
