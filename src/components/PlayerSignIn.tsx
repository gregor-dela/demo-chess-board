import React from 'react'
import { usePlayerSignIn, type PlayerSignInOptions } from '../hooks/usePlayerSignIn'

const PlayerSignIn: React.FC<PlayerSignInOptions> = (options) => {
  const { profile, error, pending, signIn, signOut } = usePlayerSignIn(options)
  const providerLabel = profile?.provider === 'apple' ? 'Apple' : 'Google'

  return (
    <section className="control-card" aria-labelledby="player-sign-in-title" aria-busy={pending}>
      <p className="control-card__eyebrow">Player</p>
      <h2 id="player-sign-in-title" className="control-card__title mt-2">
        {profile ? `Playing as ${profile.displayName}` : 'Sign in'}
      </h2>
      <p role="status" className="mt-2 text-sm text-slate-300">
        {profile
          ? `Signed in with ${providerLabel}.`
          : 'Sign in with Google or Apple to keep this profile on this browser.'}
      </p>
      {profile?.email ? <p className="mt-1 text-sm text-slate-400">{profile.email}</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-rose-200">{error}</p> : null}
      <div className="control-button-stack">
        {profile ? (
          <button type="button" onClick={signOut} className="control-button control-button--secondary">
            Sign out
          </button>
        ) : (
          <>
            <button
              type="button"
              className="control-button control-button--primary"
              disabled={pending}
              onClick={() => { void signIn('google') }}
            >
              Sign in with Google
            </button>
            <button
              type="button"
              className="control-button control-button--secondary"
              disabled={pending}
              onClick={() => { void signIn('apple') }}
            >
              Sign in with Apple
            </button>
          </>
        )}
      </div>
    </section>
  )
}

export default PlayerSignIn
