import React from 'react'
import type { DailyPuzzleModel } from '../hooks/useDailyPuzzle'

const DailyPuzzle: React.FC<{ model: DailyPuzzleModel }> = ({ model }) => {
  return (
    <section className="control-card" aria-label={model.title}>
      <p className="control-card__eyebrow">Daily puzzle</p>
      <h2 className="control-card__title mt-2">{model.title}</h2>
      <p className="mt-2 text-sm text-slate-300">{model.task}</p>
      <p className="mt-3 text-sm text-slate-100" role="status">
        {model.streakLabel}
      </p>
      {model.badge ? (
        <p className="status-pill status-pill--warning mt-3" role="status">
          <span aria-hidden="true">🔥 </span>
          {model.badge}
        </p>
      ) : null}
      {model.feedback === 'win' ? <p role="status">Win!</p> : null}
      {model.feedback === 'try-again' ? <p role="status">Try again.</p> : null}
      {model.hintLabel ? <p>{model.hintLabel}</p> : null}
      <div className="mt-4" role="radiogroup" aria-label="Difficulty">
        {model.difficulties.map((level) => (
          <label key={level} className="mr-3 text-sm text-slate-100">
            <input
              className="mr-1"
              type="radio"
              name="daily-puzzle-difficulty"
              value={level}
              checked={model.difficulty === level}
              onChange={() => model.chooseDifficulty(level)}
            />
            {model.difficultyLabel[level]}
          </label>
        ))}
      </div>
      <div className="control-button-stack">
        <button type="button" onClick={model.toggleSolving} className="control-button control-button--primary">
          {model.solving ? 'Back to the game' : model.reviewing ? 'Solve this puzzle' : "Solve today's puzzle"}
        </button>
        <button
          type="button"
          onClick={model.showHint}
          disabled={model.hintDisabled}
          className="control-button control-button--secondary"
        >
          Hint
        </button>
      </div>
      <div className="mt-4 flex flex-col gap-2">
        {model.archive.map((day) => (
          <button
            key={day.date}
            type="button"
            aria-pressed={day.selected}
            onClick={() => model.review(day.date)}
            className="control-button control-button--secondary"
          >
            Review {day.date}
          </button>
        ))}
      </div>
    </section>
  )
}

export default DailyPuzzle
