import {
  SIGN_IN_CANCELLED,
  SIGN_IN_FAILED,
  SIGN_IN_UNAVAILABLE,
  SIGN_IN_UNVERIFIED,
  profileFromAppleSignIn,
  profileFromGoogleUserInfo,
  type OAuthIdentity,
} from './oauthProfile'

export const GOOGLE_SCRIPT_SRC = 'https://accounts.google.com/gsi/client'
export const APPLE_SCRIPT_SRC = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js'
export const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo'

export type SignInAttempt =
  | { ok: true; identity: OAuthIdentity }
  | { ok: false; error: string }

export interface GoogleTokenSdk {
  accounts: {
    oauth2: {
      initTokenClient: (config: {
        client_id: string
        scope: string
        ux_mode: 'popup'
        callback: (response: { access_token?: string; error?: string }) => void
        error_callback: (error: { type?: string }) => void
      }) => {
        requestAccessToken: (override?: { prompt?: string }) => void
      }
    }
  }
}

export interface AppleSdk {
  auth: {
    init: (config: {
      clientId: string
      scope: string
      redirectURI: string
      usePopup: boolean
      nonce: string
      state: string
    }) => void
    signIn: () => Promise<{
      authorization?: { id_token?: string; state?: string }
      user?: { email?: string; name?: { firstName?: string; lastName?: string } }
    }>
  }
}

interface GoogleSignInDeps {
  loadScript?: (src: string) => Promise<void>
  getSdk?: () => GoogleTokenSdk | undefined
  fetchUserInfo?: (accessToken: string) => Promise<unknown>
}

interface AppleSignInDeps {
  loadScript?: (src: string) => Promise<void>
  getSdk?: () => AppleSdk | undefined
  createSecret?: () => string
  now?: number
}

export function createOAuthSecret(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function loadOAuthScript(src: string, doc: Document = document): Promise<void> {
  if (doc.querySelector(`script[src="${src}"]`)) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const script = doc.createElement('script')
    script.src = src
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error(SIGN_IN_UNAVAILABLE))
    doc.head.appendChild(script)
  })
}

export async function fetchGoogleUserInfo(accessToken: string): Promise<unknown> {
  const response = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) throw new Error(SIGN_IN_FAILED)
  return response.json()
}

function finishOnce(resolve: (attempt: SignInAttempt) => void): (attempt: SignInAttempt) => void {
  let settled = false
  return (attempt) => {
    if (settled) return
    settled = true
    resolve(attempt)
  }
}

export async function signInWithGoogle(clientId: string, deps: GoogleSignInDeps = {}): Promise<SignInAttempt> {
  try {
    await (deps.loadScript ?? loadOAuthScript)(GOOGLE_SCRIPT_SRC)
  } catch {
    return { ok: false, error: SIGN_IN_UNAVAILABLE }
  }

  const sdk = (deps.getSdk ?? readGoogleSdk)()
  if (!sdk?.accounts?.oauth2?.initTokenClient) {
    return { ok: false, error: SIGN_IN_UNAVAILABLE }
  }

  const fetchUserInfo = deps.fetchUserInfo ?? fetchGoogleUserInfo
  return new Promise((resolve) => {
    const finish = finishOnce(resolve)
    try {
      const client = sdk.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'openid email profile',
        ux_mode: 'popup',
        callback: (response) => {
          void completeGoogleToken(response, fetchUserInfo, finish)
        },
        error_callback: (error) => {
          finish({
            ok: false,
            error: error.type === 'popup_closed' ? SIGN_IN_CANCELLED : SIGN_IN_FAILED,
          })
        },
      })
      client.requestAccessToken({ prompt: 'select_account' })
    } catch {
      finish({ ok: false, error: SIGN_IN_FAILED })
    }
  })
}

async function completeGoogleToken(
  response: { access_token?: string; error?: string },
  fetchUserInfo: (accessToken: string) => Promise<unknown>,
  finish: (attempt: SignInAttempt) => void
): Promise<void> {
  if (response.error) {
    finish({
      ok: false,
      error: response.error === 'access_denied' ? SIGN_IN_CANCELLED : SIGN_IN_FAILED,
    })
    return
  }
  if (!response.access_token) {
    finish({ ok: false, error: SIGN_IN_UNVERIFIED })
    return
  }
  try {
    const identity = profileFromGoogleUserInfo(await fetchUserInfo(response.access_token))
    finish(identity ? { ok: true, identity } : { ok: false, error: SIGN_IN_UNVERIFIED })
  } catch {
    finish({ ok: false, error: SIGN_IN_FAILED })
  }
}

function readGoogleSdk(): GoogleTokenSdk | undefined {
  return (globalThis as { google?: GoogleTokenSdk }).google
}

function readAppleSdk(): AppleSdk | undefined {
  return (globalThis as { AppleID?: AppleSdk }).AppleID
}

function appleFailure(error: unknown): SignInAttempt {
  const code = typeof error === 'object' && error !== null && 'error' in error
    ? (error as { error?: unknown }).error
    : null
  if (code === 'popup_closed_by_user' || code === 'user_cancelled_authorize') {
    return { ok: false, error: SIGN_IN_CANCELLED }
  }
  return { ok: false, error: SIGN_IN_FAILED }
}

function appleDisplayName(user: { name?: { firstName?: string; lastName?: string } } | undefined): string | null {
  const parts = [user?.name?.firstName, user?.name?.lastName]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .map((part) => part.trim())
  return parts.length > 0 ? parts.join(' ') : null
}

export async function signInWithApple(
  clientId: string,
  redirectUri: string,
  deps: AppleSignInDeps = {}
): Promise<SignInAttempt> {
  try {
    await (deps.loadScript ?? loadOAuthScript)(APPLE_SCRIPT_SRC)
  } catch {
    return { ok: false, error: SIGN_IN_UNAVAILABLE }
  }

  const sdk = (deps.getSdk ?? readAppleSdk)()
  if (!sdk?.auth?.signIn) {
    return { ok: false, error: SIGN_IN_UNAVAILABLE }
  }

  const createSecret = deps.createSecret ?? createOAuthSecret
  const state = createSecret()
  const nonce = createSecret()
  sdk.auth.init({
    clientId,
    scope: 'name email',
    redirectURI: redirectUri,
    usePopup: true,
    nonce,
    state,
  })

  let response: Awaited<ReturnType<AppleSdk['auth']['signIn']>>
  try {
    response = await sdk.auth.signIn()
  } catch (error) {
    return appleFailure(error)
  }

  const identity = await profileFromAppleSignIn({
    clientId,
    nonce,
    expectedState: state,
    now: deps.now ?? Date.now(),
    idToken: response.authorization?.id_token ?? '',
    returnedState: response.authorization?.state ?? null,
    fullName: appleDisplayName(response.user),
    email: response.user?.email ?? null,
  })
  if (!identity) return { ok: false, error: SIGN_IN_UNVERIFIED }
  return { ok: true, identity }
}
