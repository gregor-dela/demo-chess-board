import React from 'react'
import type { GameState } from '../types/chess'
import { LESSONS } from '../tutorial/lessons'

interface TutorialPanelProps {
  gameState: GameState
  onContinueLesson?: () => void
  onRepeatLesson?: () => void
  onExitTutorial?: () => void
  onSelectLesson?: (lesson: number) => void
}

const TutorialPanel: React.FC<TutorialPanelProps> = ({
  gameState,
  onContinueLesson,
  onRepeatLesson,
  onExitTutorial,
  onSelectLesson,
}) => {
  const lesson = LESSONS[gameState.tutorialLesson]
  const task = lesson?.tasks[gameState.tutorialTaskIndex] ?? null
  const finishedLesson = !!lesson && !task && !gameState.tutorialHold
  const courseDone = gameState.tutorialLesson >= LESSONS.length
  const lastLesson = gameState.tutorialLesson === LESSONS.length - 1

  return (
    <section className="control-card" aria-labelledby="tutorial-title">
      <p className="control-card__eyebrow">Lessons</p>
      <h2 id="tutorial-title" className="control-section-title">
        {courseDone ? 'Lessons complete' : `Lesson ${gameState.tutorialLesson + 1} of ${LESSONS.length}`}
      </h2>
      {lesson && <p className="control-card__title">{lesson.title}</p>}
      {lesson && <p className="mt-2">{lesson.summary}</p>}

      <div className="mt-3 space-y-2" role="status" aria-live="polite" data-testid="tutorial-prompt">
        {courseDone && <p>You finished every lesson.</p>}
        {task && <p>{task.prompt}</p>}
        {gameState.tutorialFeedback === 'incorrect' && <p>No, try again!</p>}
        {finishedLesson && <p>Lesson complete.</p>}
      </div>

      <div className="control-button-stack">
        {gameState.tutorialHold && (
          <button type="button" className="control-button control-button--primary" onClick={onContinueLesson}>
            Next task
          </button>
        )}
        {finishedLesson && (
          <>
            <button type="button" className="control-button control-button--primary" onClick={onContinueLesson}>
              {lastLesson ? 'Finish?' : 'Continue to the next?'}
            </button>
            <button type="button" className="control-button control-button--secondary" onClick={onRepeatLesson}>
              Repeat?
            </button>
          </>
        )}
        {courseDone && (
          <button type="button" className="control-button control-button--primary" onClick={() => onSelectLesson?.(0)}>
            Start again
          </button>
        )}
        <button type="button" className="control-button control-button--secondary" onClick={onExitTutorial}>
          Back to game
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2" role="group" aria-label="Choose a lesson">
        {LESSONS.map((item, index) => (
          <button
            key={item.title}
            type="button"
            aria-pressed={index === gameState.tutorialLesson}
            className="rounded-lg border border-white/10 bg-slate-800 px-3 py-2 text-left text-sm text-slate-100 hover:bg-slate-700 aria-pressed:border-cyan-300"
            onClick={() => onSelectLesson?.(index)}
          >
            {`Lesson ${index + 1}: ${item.title}`}
          </button>
        ))}
      </div>
    </section>
  )
}

export default TutorialPanel
