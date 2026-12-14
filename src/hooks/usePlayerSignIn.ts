import { useCallback, useState } from 'react'
import {
  acceptSignedInPlayer,
  configuredClientId,
  loadSignedInProfile,
  notConfiguredMessage,
  signOutProfile,
  SIGN_IN_FAILED,
  type OAuthProviderName,
  type OAuthStorage,
  type SignedInProfile,
} from '../utils/oauthProfile'
import {
  signInWithApple as requestAppleSignIn,
  signInWithGoogle as requestGoogleSignIn,
  type SignInAttempt,
} from '../utils/oauthSignIn'

declare global {
  interface ImportMetaEnv {
    readonly VITE_GOOGLE_CLIENT_ID?: string
    readonly VITE_APPLE_CLIENT_ID?: string
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv
  }
}

export interface PlayerSignInOptions {
  storage?: OAuthStorage
  clientIds?: { google?: string; apple?: string }
  redirectUri?: string
  createId?: () => string
  signInWithGoogle?: (clientId: string) => Promise<SignInAttempt>
  signInWithApple?: (clientId: string, redirectUri: string) => Promise<SignInAttempt>
}

function browserStorage(): OAuthStorage {
  return window.localStorage
}

export function usePlayerSignIn(options: PlayerSignInOptions = {}): {
  profile: SignedInProfile | null
  error: string | null
  pending: boolean
  signIn: (provider: OAuthProviderName) => Promise<void>
  signOut: () => void
} {
  const storage = options.storage ?? browserStorage()
  const [profile, setProfile] = useState<SignedInProfile | null>(() => loadSignedInProfile(storage))
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const signIn = useCallback(async (provider: OAuthProviderName) => {
    const clientIds = options.clientIds ?? {
      google: import.meta.env.VITE_GOOGLE_CLIENT_ID,
      apple: import.meta.env.VITE_APPLE_CLIENT_ID,
    }
    const clientId = configuredClientId(provider === 'google' ? clientIds.google : clientIds.apple)
    if (!clientId) {
      setError(notConfiguredMessage(provider))
      return
    }

    setPending(true)
    setError(null)
    const attempt = provider === 'google'
      ? await (options.signInWithGoogle ?? requestGoogleSignIn)(clientId)
      : await (options.signInWithApple ?? requestAppleSignIn)(
        clientId,
        options.redirectUri ?? window.location.origin
      )
    setPending(false)
    if (!attempt.ok) {
      setError(attempt.error)
      return
    }

    const next = acceptSignedInPlayer(
      storage,
      attempt.identity,
      options.createId ?? (() => crypto.randomUUID())
    )
    if (!next) {
      setError(SIGN_IN_FAILED)
      return
    }
    setProfile(next)
  }, [
    options.clientIds,
    options.createId,
    options.redirectUri,
    options.signInWithApple,
    options.signInWithGoogle,
    storage,
  ])

  const signOut = useCallback(() => {
    signOutProfile(storage)
    setProfile(null)
    setError(null)
    setPending(false)
  }, [storage])

  return { profile, error, pending, signIn, signOut }
}
