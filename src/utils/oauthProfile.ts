export const OAUTH_PROFILE_KEY = 'chess.player.oauth'
export const OAUTH_LINKS_KEY = 'chess.player.oauth.links'
export const PLAYER_SESSION_KEY = 'chess.player.session'
export const SIGN_IN_CANCELLED = 'Sign-in was cancelled.'
export const SIGN_IN_FAILED = 'Sign-in failed.'
export const SIGN_IN_UNVERIFIED = 'Sign-in could not be verified.'
export const SIGN_IN_UNAVAILABLE = 'Sign-in could not be loaded.'

const MAX_DISPLAY_NAME_LENGTH = 32
const MAX_SUBJECT_LENGTH = 255
const PLAYER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type OAuthProviderName = 'google' | 'apple'

export interface OAuthStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface OAuthIdentity {
  provider: OAuthProviderName
  subject: string
  displayName: string
  email: string | null
}

export interface SignedInProfile extends OAuthIdentity {
  id: string
}

export interface AppleSignInProof {
  clientId: string
  nonce: string
  expectedState: string
  now: number
  idToken: string
  returnedState: string | null
  fullName?: string | null
  email?: string | null
}

export function notConfiguredMessage(provider: OAuthProviderName): string {
  return provider === 'google'
    ? 'Google sign-in is not configured.'
    : 'Apple sign-in is not configured.'
}

export function configuredClientId(value: string | undefined): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  return trimmed
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPlayerId(id: string): boolean {
  return PLAYER_ID_PATTERN.test(id)
}

function normalizeDisplayName(name: string): string | null {
  const normalized = name.trim().replace(/\s+/g, ' ')
  if (!normalized) return null
  const limited = normalized.length <= MAX_DISPLAY_NAME_LENGTH
    ? normalized
    : normalized.slice(0, MAX_DISPLAY_NAME_LENGTH).trim()
  return limited || null
}

function readSubject(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > MAX_SUBJECT_LENGTH) return null
  return trimmed
}

function readEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed || null
}

function displayNameFrom(name: string | null, email: string | null, fallback: string): string {
  if (name) {
    const normalized = normalizeDisplayName(name)
    if (normalized) return normalized
  }
  if (email) {
    const at = email.indexOf('@')
    const local = at === -1 ? email : email.slice(0, at)
    const normalized = normalizeDisplayName(local)
    if (normalized) return normalized
  }
  return fallback
}

export function profileFromGoogleUserInfo(payload: unknown): OAuthIdentity | null {
  if (!isRecord(payload)) return null
  const subject = readSubject(payload.sub)
  if (!subject) return null
  const email = payload.email_verified === false ? null : readEmail(payload.email)
  const name = typeof payload.name === 'string' ? payload.name : null
  return {
    provider: 'google',
    subject,
    displayName: displayNameFrom(name, email, 'Google player'),
    email,
  }
}

function decodeBase64Url(value: string): string | null {
  try {
    const padding = value.length % 4 === 0 ? '' : '='.repeat(4 - (value.length % 4))
    const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + padding)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  } catch {
    return null
  }
}

function decodeJwtPayload(token: string): unknown {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const json = decodeBase64Url(parts[1])
  if (json === null) return null
  try {
    return JSON.parse(json) as unknown
  } catch {
    return null
  }
}

function audienceMatches(audience: unknown, clientId: string): boolean {
  if (typeof audience === 'string') return audience === clientId
  if (!Array.isArray(audience)) return false
  return audience.some((item) => item === clientId)
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return new Uint8Array(digest)
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

async function nonceMatches(claim: unknown, nonce: string): Promise<boolean> {
  if (typeof claim !== 'string' || !claim) return false
  if (claim === nonce) return true
  const digest = await sha256Bytes(nonce)
  return claim === bytesToHex(digest) || claim === bytesToBase64Url(digest)
}

export async function profileFromAppleSignIn(input: AppleSignInProof): Promise<OAuthIdentity | null> {
  if (input.returnedState !== input.expectedState) return null
  const payload = decodeJwtPayload(input.idToken)
  if (!isRecord(payload)) return null
  if (payload.iss !== 'https://appleid.apple.com') return null
  if (!audienceMatches(payload.aud, input.clientId)) return null
  if (typeof payload.exp !== 'number' || payload.exp <= Math.floor(input.now / 1000)) return null
  if (!(await nonceMatches(payload.nonce, input.nonce))) return null
  const subject = readSubject(payload.sub)
  if (!subject) return null
  const email = readEmail(payload.email) ?? readEmail(input.email)
  const name = typeof input.fullName === 'string' ? input.fullName : null
  return {
    provider: 'apple',
    subject,
    displayName: displayNameFrom(name, email, 'Apple player'),
    email,
  }
}

function serializeProfile(profile: SignedInProfile): string {
  return JSON.stringify({
    id: profile.id,
    provider: profile.provider,
    subject: profile.subject,
    displayName: profile.displayName,
    email: profile.email,
  })
}

function profileFromRecord(value: Record<string, unknown>): SignedInProfile | null {
  if (typeof value.id !== 'string' || !isPlayerId(value.id)) return null
  if (value.provider !== 'google' && value.provider !== 'apple') return null
  const subject = readSubject(value.subject)
  if (!subject) return null
  if (typeof value.displayName !== 'string') return null
  const displayName = normalizeDisplayName(value.displayName)
  if (!displayName) return null
  const email = value.email === null ? null : readEmail(value.email)
  if (value.email !== null && email === null) return null
  return {
    id: value.id,
    provider: value.provider,
    subject,
    displayName,
    email,
  }
}

export function loadSignedInProfile(storage: OAuthStorage): SignedInProfile | null {
  const raw = storage.getItem(OAUTH_PROFILE_KEY)
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    const profile = isRecord(parsed) ? profileFromRecord(parsed) : null
    if (!profile) {
      storage.removeItem(OAUTH_PROFILE_KEY)
      return null
    }
    const canonical = serializeProfile(profile)
    if (raw !== canonical) storage.setItem(OAUTH_PROFILE_KEY, canonical)
    return profile
  } catch {
    storage.removeItem(OAUTH_PROFILE_KEY)
    return null
  }
}

function readGuestId(storage: OAuthStorage): string | null {
  const raw = storage.getItem(PLAYER_SESSION_KEY)
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || typeof parsed.id !== 'string' || !isPlayerId(parsed.id)) return null
    return parsed.id
  } catch {
    return null
  }
}

function readLinks(storage: OAuthStorage): Record<string, string> {
  const raw = storage.getItem(OAUTH_LINKS_KEY)
  if (raw === null) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return {}
    const links: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed)) {
      const prefix = key.startsWith('google:') ? 'google:' : key.startsWith('apple:') ? 'apple:' : null
      if (prefix && key.length > prefix.length) {
        if (typeof value === 'string' && isPlayerId(value)) links[key] = value
      }
    }
    return links
  } catch {
    return {}
  }
}

function linkKey(identity: OAuthIdentity): string {
  return `${identity.provider}:${identity.subject}`
}

export function acceptSignedInPlayer(
  storage: OAuthStorage,
  identity: OAuthIdentity,
  createId: () => string
): SignedInProfile | null {
  const links = readLinks(storage)
  const key = linkKey(identity)
  const linked = links[key]
  let id = linked && isPlayerId(linked) ? linked : null
  if (!id) {
    const guestId = readGuestId(storage)
    const guestTaken = guestId !== null && Object.values(links).includes(guestId)
    if (guestId && !guestTaken) id = guestId
  }
  if (!id) {
    const created = createId()
    if (!isPlayerId(created)) return null
    id = created
  }

  const profile: SignedInProfile = {
    id,
    provider: identity.provider,
    subject: identity.subject,
    displayName: identity.displayName,
    email: identity.email,
  }
  links[key] = id
  storage.setItem(OAUTH_PROFILE_KEY, serializeProfile(profile))
  storage.setItem(OAUTH_LINKS_KEY, JSON.stringify(links))
  return profile
}

export function signOutProfile(storage: OAuthStorage): void {
  storage.removeItem(OAUTH_PROFILE_KEY)
}
