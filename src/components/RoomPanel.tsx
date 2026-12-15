import React, { useState } from 'react'
import { formatRating } from '../ratings/glicko2'
import { formatClock, sideRemaining } from '../rooms/clock'
import type { RoomView, SeatRating } from '../rooms/types'

export type RoomPhase = 'lobby' | 'creating' | 'invite' | 'joining' | 'pin' | 'match'

interface RoomPanelProps {
  phase: RoomPhase
  now: number
  error: string | null
  shareUrl?: string | null
  pin?: string | null
  view?: RoomView | null
  leaderboard?: Array<SeatRating & { displayName: string }>
  onCreate: () => void
  onTakeSeat: () => void
  onSubmitPin: (pin: string) => void
}

function seatLine(rating: SeatRating | null): string {
  return rating ? formatRating(rating.rating, rating.rd) : 'Unrated'
}

function resultCopy(view: RoomView): string | null {
  if (view.resultReason === 'timeout') return 'Time is up.'
  if (view.resultReason === 'checkmate') return 'Checkmate.'
  if (view.status === 'draw') return 'Draw.'
  return null
}

const RoomPanel: React.FC<RoomPanelProps> = ({
  phase,
  now,
  error,
  shareUrl,
  pin,
  view,
  leaderboard = [],
  onCreate,
  onTakeSeat,
  onSubmitPin,
}) => {
  const [draft, setDraft] = useState('')
  const active = view && view.status === 'playing' ? view.currentPlayer : null
  const result = view ? resultCopy(view) : null

  return (
    <section className="control-card" aria-label="Play room">
      <p className="control-card__eyebrow">Play room</p>
      <h2 className="control-card__title">Shared game</h2>
      {error ? <p role="alert">{error}</p> : null}

      {phase === 'lobby' || phase === 'creating' ? (
        <div className="control-button-stack">
          <button
            type="button"
            className="control-button control-button--primary"
            onClick={onCreate}
            disabled={phase === 'creating'}
          >
            {phase === 'creating' ? 'Creating room…' : 'Create room'}
          </button>
        </div>
      ) : null}

      {phase === 'invite' && shareUrl ? (
        <div className="control-button-stack">
          <label htmlFor="room-share-link">Share link</label>
          <input id="room-share-link" className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm" readOnly value={shareUrl} />
          {pin ? <p>Pin {pin}</p> : null}
          <button type="button" className="control-button control-button--primary" onClick={onTakeSeat}>
            Take a seat
          </button>
        </div>
      ) : null}

      {phase === 'pin' ? (
        <form
          className="control-button-stack"
          onSubmit={(event) => {
            event.preventDefault()
            onSubmitPin(draft)
          }}
        >
          <label htmlFor="room-pin">Room pin</label>
          <input
            id="room-pin"
            className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm"
            inputMode="numeric"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <button type="submit" className="control-button control-button--primary" onClick={() => onSubmitPin(draft)}>
            Join room
          </button>
        </form>
      ) : null}

      {phase === 'joining' ? <p>Joining room…</p> : null}

      {phase === 'match' && view ? (
        <div className="mt-4 flex flex-col gap-2 text-sm text-slate-200">
          <p>{view.you ? `You play ${view.you}.` : 'Taking a seat.'}</p>
          {view.status === 'waiting' ? <p>Waiting for the other player.</p> : null}
          {(view.status === 'waiting' || view.status === 'playing') && view.moves.length === 0 ? (
            <>
              <p>White {seatLine(view.whiteRating)}</p>
              <p>Black {seatLine(view.blackRating)}</p>
            </>
          ) : null}
          {result ? <p>{result}</p> : null}
          <p>White {formatClock(sideRemaining(view.clocks, 'white', active, now))}</p>
          <p>Black {formatClock(sideRemaining(view.clocks, 'black', active, now))}</p>
          <ol aria-label="Room moves">
            {view.moves.map((move, index) => (
              <li key={`${move.from}${move.to}${index}`}>{move.notation}</li>
            ))}
          </ol>
        </div>
      ) : null}
      {leaderboard.length > 0 ? (
        <ol aria-label="Leaderboard">
          {leaderboard.map((player, index) => (
            <li key={`${player.displayName}-${index}`}>{player.displayName} {formatRating(player.rating, player.rd)}</li>
          ))}
        </ol>
      ) : null}
    </section>
  )
}

export default RoomPanel
