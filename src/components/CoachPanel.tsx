import React, { useEffect, useRef, useState } from 'react'
import type { GameState, MoveGrade } from '../types/chess'
import { QUIZ_POSITIONS, solutionHints } from '../utils/coach'

const GRADE_LABEL: Record<MoveGrade, string> = {
  good: 'Good',
  mistake: 'Mistake',
  blunder: 'Blunder',
}

interface CoachPanelProps {
  gameState: GameState
  onRevealHint?: () => void
  onNextQuiz?: () => void
  onRetryQuiz?: () => void
  onLeaveQuiz?: () => void
}

const CoachPanel: React.FC<CoachPanelProps> = ({
  gameState,
  onRevealHint,
  onNextQuiz,
  onRetryQuiz,
  onLeaveQuiz,
}) => {
  const coach = gameState.coach
  const regionRef = useRef<HTMLElement>(null)
  const moveRef = useRef<HTMLParagraphElement>(null)
  const [explanationOpen, setExplanationOpen] = useState(false)
  const attempt = coach?.attempt

  useEffect(() => {
    setExplanationOpen(false)
    regionRef.current?.focus()
  }, [attempt])

  useEffect(() => {
    if (coach?.hintLevel === 3) moveRef.current?.focus()
  }, [coach?.hintLevel])

  if (!coach) return null

  const puzzle = QUIZ_POSITIONS[coach.index]
  const hints = solutionHints(puzzle).slice(0, coach.hintLevel)

  return (
    <section ref={regionRef} className="control-card" aria-label="Winning-move quiz" tabIndex={-1}>
      <p className="control-card__eyebrow">Coach</p>
      <h2 className="control-section-title">What is the winning move?</h2>
      <p>{`Mate in ${puzzle.mateIn}. Puzzle ${coach.index + 1} of ${QUIZ_POSITIONS.length}.`}</p>
      {hints.map((hint, index) => {
        const isRevealedMove = coach.hintLevel === 3 && index === hints.length - 1
        return (
          <p key={hint} ref={isRevealedMove ? moveRef : undefined} tabIndex={isRevealedMove ? -1 : undefined}>
            {hint}
          </p>
        )
      })}
      {explanationOpen && <p>{puzzle.explanation}</p>}
      {coach.grade && <p role="status">{GRADE_LABEL[coach.grade]}</p>}
      <div className="control-button-stack">
        <button
          type="button"
          onClick={onRevealHint}
          disabled={coach.hintLevel >= 3}
          className="control-button control-button--primary"
        >
          Hint
        </button>
        <button
          type="button"
          onClick={() => setExplanationOpen(true)}
          className="control-button control-button--secondary"
        >
          Explain the move
        </button>
        <button type="button" onClick={onRetryQuiz} className="control-button control-button--secondary">
          Try again
        </button>
        <button type="button" onClick={onNextQuiz} className="control-button control-button--secondary">
          Next puzzle
        </button>
        <button type="button" onClick={onLeaveQuiz} className="control-button control-button--secondary">
          Leave quiz
        </button>
      </div>
    </section>
  )
}

export default CoachPanel
