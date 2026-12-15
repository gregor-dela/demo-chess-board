import React, { useState } from 'react'
import type { TimeControlId, TournamentFormat, TournamentView } from '../tournaments/director'

interface TournamentDraft {
  format: TournamentFormat
  timeControl: TimeControlId
  rounds?: number
}

interface TournamentPanelProps {
  tournament: TournamentView | null
  error: string | null
  busy: boolean
  onCreate: (input: TournamentDraft) => void
  onFind: (id: string) => void
  onRegister: () => void
  onStart: () => void
  onOpenGame: (code: string, pin: string) => void
}

function points(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

const TournamentPanel: React.FC<TournamentPanelProps> = ({
  tournament,
  error,
  busy,
  onCreate,
  onFind,
  onRegister,
  onStart,
  onOpenGame,
}) => {
  const [format, setFormat] = useState<TournamentFormat>('round_robin')
  const [timeControl, setTimeControl] = useState<TimeControlId>('blitz')
  const [rounds, setRounds] = useState('5')
  const [existingId, setExistingId] = useState('')
  const you = tournament?.you
  const roomCode = you?.roomCode
  const pin = you?.pin

  return (
    <section className="control-card" aria-label="Open Tournament">
      <p className="control-card__eyebrow">Open Tournament</p>
      <h2 className="control-card__title">Round robin and Swiss</h2>
      {error ? <p role="alert">{error}</p> : null}

      {!tournament ? (
        <form
          className="control-button-stack"
          onSubmit={(event) => {
            event.preventDefault()
            onCreate({
              format,
              timeControl,
              ...(format === 'swiss' ? { rounds: Number(rounds) } : {}),
            })
          }}
        >
          <label htmlFor="tournament-format">Format</label>
          <select
            id="tournament-format"
            value={format}
            onChange={(event) => setFormat(event.target.value === 'swiss' ? 'swiss' : 'round_robin')}
          >
            <option value="round_robin">Round robin</option>
            <option value="swiss">Swiss</option>
          </select>
          <label htmlFor="tournament-time">Time control</label>
          <select
            id="tournament-time"
            value={timeControl}
            onChange={(event) => {
              const value = event.target.value
              if (value === 'bullet' || value === 'blitz' || value === 'rapid') setTimeControl(value)
            }}
          >
            <option value="bullet">Bullet 1+0</option>
            <option value="blitz">Blitz 3+0</option>
            <option value="rapid">Rapid 10+0</option>
          </select>
          {format === 'swiss' ? (
            <>
              <label htmlFor="tournament-rounds">Rounds</label>
              <input
                id="tournament-rounds"
                inputMode="numeric"
                value={rounds}
                onChange={(event) => setRounds(event.target.value)}
              />
            </>
          ) : null}
          <button type="submit" className="control-button control-button--primary" disabled={busy}>
            Open tournament
          </button>
          <label htmlFor="existing-tournament">Tournament id</label>
          <input
            id="existing-tournament"
            value={existingId}
            onChange={(event) => setExistingId(event.target.value)}
          />
          <button type="button" className="control-button control-button--secondary" disabled={busy || existingId.trim() === ''} onClick={() => onFind(existingId)}>
            Find tournament
          </button>
        </form>
      ) : null}

      {tournament ? (
        <div className="mt-4 flex flex-col gap-3 text-sm text-slate-200">
          <label htmlFor="tournament-id">Tournament id</label>
          <input id="tournament-id" readOnly value={tournament.id} />
          <p role="status">
            {tournament.status === 'registration'
              ? `${tournament.registered} / ${tournament.capacity} registered`
              : tournament.status === 'done'
                ? 'Tournament complete'
                : `Round ${tournament.currentRound} of ${tournament.rounds}`}
          </p>
          {tournament.status === 'registration' ? (
            <div className="control-button-stack">
              <button type="button" className="control-button control-button--secondary" onClick={onRegister} disabled={busy || tournament.you.registered}>
                {tournament.you.registered ? 'Registered' : 'Register'}
              </button>
              <button type="button" className="control-button control-button--primary" onClick={onStart} disabled={busy}>
                Start tournament
              </button>
            </div>
          ) : null}
          {you?.color && you.opponentName ? <p>You play {you.color} against {you.opponentName}.</p> : null}
          {you?.bye ? <p>Bye this round.</p> : null}
          {roomCode && pin ? (
            <button type="button" className="control-button control-button--primary" onClick={() => onOpenGame(roomCode, pin)}>
              Open your game
            </button>
          ) : null}
          <table>
            <caption>Standings</caption>
            <thead>
              <tr>
                <th>Rank</th>
                <th>Player</th>
                <th>Points</th>
                <th>Buchholz</th>
              </tr>
            </thead>
            <tbody>
              {tournament.standings.map((row) => (
                <tr key={`${row.rank}-${row.displayName}`}>
                  <td>{row.rank}</td>
                  <td>{row.displayName}</td>
                  <td>{points(row.points)}</td>
                  <td>{points(row.buchholz)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  )
}

export default TournamentPanel
