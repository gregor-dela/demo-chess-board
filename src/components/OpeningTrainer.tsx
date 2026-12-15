import React, { useEffect, useRef, useState } from 'react'
import { usePlayerIdentity } from '../hooks/usePlayerIdentity'
import type { PlayerStorage } from '../utils/playerIdentity'
import {
  OPENINGS,
  beginDrill,
  loadOpeningProgress,
  saveOpeningProgress,
  streakLength,
  submitAnswer,
  type Drill,
  type DrillFeedback,
  type OpeningId,
  type OpeningProgress,
} from '../utils/openingFlashcards'

interface OpeningTrainerProps {
  storage?: PlayerStorage
  now?: () => number
}

function browserStorage(): PlayerStorage {
  return window.localStorage
}

function streakLabel(days: number): string {
  return days === 1 ? 'Streak: 1 day' : `Streak: ${days} days`
}

function feedbackText(feedback: DrillFeedback): string {
  if (feedback.outcome === 'correct') return 'Correct.'
  return `No, ${feedback.openingName} was ${feedback.answer}. Try again?`
}

function keepTextUndo(event: React.KeyboardEvent<HTMLInputElement>) {
  if (!(event.ctrlKey || event.metaKey)) return
  const key = event.key.toLowerCase()
  if (key === 'z' || key === 'y') event.stopPropagation()
}

const OpeningTrainer: React.FC<OpeningTrainerProps> = ({ storage, now }) => {
  const resolved = storage ?? browserStorage()
  const clock = now ?? Date.now
  const { player } = usePlayerIdentity(resolved)
  const [progress, setProgress] = useState<OpeningProgress>(() => loadOpeningProgress(resolved, player.id))
  const [drill, setDrill] = useState<Drill | null>(null)
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!drill?.card) return
    inputRef.current?.focus()
  }, [drill])

  const store = (next: OpeningProgress) => {
    if (next === progress) return
    saveOpeningProgress(resolved, player.id, next)
    setProgress(next)
  }

  const selectOpening = (openingId: OpeningId) => {
    if (drill?.openingId === openingId && drill.card && drill.feedback?.outcome === 'miss') return
    const next = beginDrill(progress, openingId, clock())
    store(next.progress)
    setDrill(next)
    setDraft('')
  }

  const submitReply = (event: React.FormEvent) => {
    event.preventDefault()
    if (!drill) return
    const next = submitAnswer(drill, draft, clock())
    store(next.progress)
    setDrill(next)
    setDraft('')
  }

  const opening = OPENINGS.find((entry) => entry.id === drill?.openingId) ?? null

  return (
    <section className="control-card" aria-labelledby="opening-trainer-title">
      <p className="control-card__eyebrow">Study</p>
      <h2 id="opening-trainer-title" className="control-card__title mt-2">
        Opening flashcards
      </h2>
      <p className="mt-2 text-sm text-slate-300" role="status">
        {streakLabel(streakLength(progress, clock()))}
      </p>
      <div className="control-button-stack" role="group" aria-label="Openings">
        {OPENINGS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={drill?.openingId === entry.id}
            onClick={() => selectOpening(entry.id)}
            className={
              drill?.openingId === entry.id
                ? 'control-button control-button--primary'
                : 'control-button control-button--secondary'
            }
          >
            {entry.name}
            <span className="ml-2 text-xs font-semibold uppercase tracking-[0.14em] opacity-80">
              {entry.eco}
            </span>
          </button>
        ))}
      </div>
      {drill?.card ? (
        <form onSubmit={submitReply} className="control-button-stack">
          <p id="opening-prompt" className="text-sm text-slate-200">
            {drill.card.prompt}
          </p>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
            Box {drill.card.box}
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <label
              htmlFor="opening-answer"
              className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400"
            >
              Your reply
            </label>
            <input
              ref={inputRef}
              id="opening-answer"
              name="reply"
              value={draft}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-describedby="opening-prompt"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={keepTextUndo}
              className="w-full rounded-xl border border-white/10 bg-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
            />
          </div>
          <button type="submit" className="control-button control-button--primary">
            Check move
          </button>
        </form>
      ) : opening && drill?.nextReview ? (
        <p className="mt-4 text-sm text-slate-300" role="status">
          Nothing due for {opening.name}. Next review {drill.nextReview}.
        </p>
      ) : (
        <p className="mt-4 text-sm text-slate-300">Choose an opening to drill.</p>
      )}
      {drill?.feedback ? (
        <p
          role="status"
          className={drill.feedback.outcome === 'correct' ? 'mt-3 text-sm text-emerald-200' : 'mt-3 text-sm text-rose-200'}
        >
          {feedbackText(drill.feedback)}
        </p>
      ) : null}
    </section>
  )
}

export default OpeningTrainer
