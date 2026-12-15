import React, { useEffect, useRef, useState } from 'react'
import { usePlayerIdentity } from '../hooks/usePlayerIdentity'
import { formatRating } from '../ratings/glicko2'
import type { SeatRating } from '../rooms/types'
import { MAX_DISPLAY_NAME_LENGTH, type PlayerStorage } from '../utils/playerIdentity'

interface PlayerIdentityProps {
  storage?: PlayerStorage
  standing?: SeatRating | null
}

const PlayerIdentity: React.FC<PlayerIdentityProps> = ({ storage, standing = null }) => {
  const { player, updateDisplayName } = usePlayerIdentity(storage)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(player.displayName)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  const startEditing = () => {
    setDraft(player.displayName)
    setError(null)
    setEditing(true)
  }

  const cancelEditing = () => {
    setDraft(player.displayName)
    setError(null)
    setEditing(false)
  }

  const saveName = (event: React.FormEvent) => {
    event.preventDefault()
    if (!updateDisplayName(draft)) {
      setError(`Enter a display name up to ${MAX_DISPLAY_NAME_LENGTH} characters.`)
      return
    }
    setError(null)
    setEditing(false)
  }

  return (
    <section className="control-card" aria-labelledby="player-identity-title">
      <p className="control-card__eyebrow">Player</p>
      <h2 id="player-identity-title" className="control-card__title mt-2">
        Playing as {player.displayName}
      </h2>
      {standing ? (
        <p className="mt-2 text-sm text-slate-300">{formatRating(standing.rating, standing.rd)}</p>
      ) : (
        <p className="mt-2 text-sm text-slate-300">Anonymous guest. Games are not rated.</p>
      )}
      {editing ? (
        <form onSubmit={saveName} className="control-button-stack">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            <label
              htmlFor="player-display-name"
              className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400"
            >
              Display name
            </label>
            <input
              ref={inputRef}
              id="player-display-name"
              name="displayName"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return
                event.preventDefault()
                cancelEditing()
              }}
              className="w-full rounded-xl border border-white/10 bg-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
            />
          </div>
          {error ? <p role="alert" className="text-sm text-rose-200">{error}</p> : null}
          <button type="submit" className="control-button control-button--primary">
            Save name
          </button>
          <button type="button" onClick={cancelEditing} className="control-button control-button--secondary">
            Cancel
          </button>
        </form>
      ) : (
        <div className="control-button-stack">
          <button type="button" onClick={startEditing} className="control-button control-button--secondary">
            Change name
          </button>
        </div>
      )}
    </section>
  )
}

export default PlayerIdentity
