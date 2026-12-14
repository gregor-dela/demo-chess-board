import { describe, expect, it } from 'vitest'
import {
  OAUTH_LINKS_KEY,
  OAUTH_PROFILE_KEY,
  PLAYER_SESSION_KEY,
  SIGN_IN_CANCELLED,
  SIGN_IN_FAILED,
  SIGN_IN_UNAVAILABLE,
  SIGN_IN_UNVERIFIED,
  acceptSignedInPlayer,
  configuredClientId,
  loadSignedInProfile,
  notConfiguredMessage,
  profileFromAppleSignIn,
  profileFromGoogleUserInfo,
  signOutProfile,
  type OAuthStorage,
} from '../oauthProfile'

const GUEST_ID = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'
const OTHER_ID = 'b2c3d4e5-f6a7-4890-b123-456789abcdef'
const THIRD_ID = 'c3d4e5f6-a7b8-4901-8234-56789abcdef0'

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial))
  const storage: OAuthStorage & { items: Map<string, string> } = {
    items,
    getItem(key) {
      return items.has(key) ? items.get(key)! : null
    },
    setItem(key, value) {
      items.set(key, value)
    },
    removeItem(key) {
      items.delete(key)
    },
  }
  return storage
}

describe('oauth profile copy', () => {
  it('uses stable sign-in messages', () => {
    expect(SIGN_IN_CANCELLED).toBe('Sign-in was cancelled.')
    expect(SIGN_IN_FAILED).toBe('Sign-in failed.')
    expect(SIGN_IN_UNVERIFIED).toBe('Sign-in could not be verified.')
    expect(SIGN_IN_UNAVAILABLE).toBe('Sign-in could not be loaded.')
    expect(notConfiguredMessage('google')).toBe('Google sign-in is not configured.')
    expect(notConfiguredMessage('apple')).toBe('Apple sign-in is not configured.')
    expect(configuredClientId('  client  ')).toBe('client')
    expect(configuredClientId('   ')).toBeNull()
    expect(configuredClientId(undefined)).toBeNull()
  })
})

describe('profileFromGoogleUserInfo', () => {
  it('builds a Google profile from the userinfo document', () => {
    expect(profileFromGoogleUserInfo({
      sub: '109876543210',
      name: '  Ada   Lovelace  ',
      email: ' ada@example.com ',
      email_verified: true,
    })).toEqual({
      provider: 'google',
      subject: '109876543210',
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
    })
  })

  it('falls back to the email local part, then to Google player', () => {
    expect(profileFromGoogleUserInfo({
      sub: 'google-sub',
      name: '   ',
      email: 'ada.lovelace@example.com',
      email_verified: true,
    })?.displayName).toBe('ada.lovelace')

    expect(profileFromGoogleUserInfo({
      sub: 'google-sub',
      email: 'not-an-email',
      email_verified: true,
    })).toEqual({
      provider: 'google',
      subject: 'google-sub',
      displayName: 'not-an-email',
      email: 'not-an-email',
    })

    expect(profileFromGoogleUserInfo({
      sub: 'google-sub',
      name: '   ',
      email: 'ada@example.com',
      email_verified: false,
    })).toEqual({
      provider: 'google',
      subject: 'google-sub',
      displayName: 'Google player',
      email: null,
    })
  })

  it('truncates a long display name to 32 characters', () => {
    expect(profileFromGoogleUserInfo({
      sub: 'google-sub',
      name: `${'a'.repeat(40)}`,
      email_verified: true,
    })?.displayName).toBe('a'.repeat(32))
  })

  it('rejects a document that is not a Google account', () => {
    expect(profileFromGoogleUserInfo(null)).toBeNull()
    expect(profileFromGoogleUserInfo([])).toBeNull()
    expect(profileFromGoogleUserInfo({ name: 'Ada' })).toBeNull()
    expect(profileFromGoogleUserInfo({ sub: '   ' })).toBeNull()
    expect(profileFromGoogleUserInfo({ sub: 'x'.repeat(256) })).toBeNull()
    expect(profileFromGoogleUserInfo({ sub: 109 })).toBeNull()
  })
})

function base64url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function jwt(payload: object): string {
  const encode = (value: object) => base64url(JSON.stringify(value))
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.sig`
}

const NOW = 1_700_000_000_000

function appleToken(overrides: Record<string, unknown> = {}): string {
  return jwt({
    iss: 'https://appleid.apple.com',
    aud: 'apple-client',
    exp: 1_700_000_001,
    nonce: 'nonce-1',
    sub: 'apple-sub',
    email: 'grace@example.com',
    ...overrides,
  })
}

describe('profileFromAppleSignIn', () => {
  const base = {
    clientId: 'apple-client',
    nonce: 'nonce-1',
    expectedState: 'state-1',
    now: NOW,
    returnedState: 'state-1',
    idToken: appleToken(),
  }

  it('uses the Apple account name and the email from the token', async () => {
    await expect(profileFromAppleSignIn({
      ...base,
      fullName: '  Grace   Hopper ',
      email: 'other@example.com',
    })).resolves.toEqual({
      provider: 'apple',
      subject: 'apple-sub',
      displayName: 'Grace Hopper',
      email: 'grace@example.com',
    })
  })

  it('accepts the raw nonce or a SHA-256 digest of it', async () => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('nonce-1'))
    const bytes = new Uint8Array(digest)
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    const base64urlDigest = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')

    await expect(profileFromAppleSignIn({
      ...base,
      idToken: appleToken({ nonce: hex, email: undefined }),
      fullName: null,
    })).resolves.toMatchObject({ displayName: 'Apple player', email: null })

    await expect(profileFromAppleSignIn({
      ...base,
      idToken: appleToken({ nonce: base64urlDigest }),
    })).resolves.toMatchObject({ subject: 'apple-sub', email: 'grace@example.com' })
  })

  it('rejects a token that is not this Apple sign-in', async () => {
    const rejected = [
      { ...base, returnedState: 'other' },
      { ...base, returnedState: null },
      { ...base, idToken: 'not-a-token' },
      { ...base, idToken: appleToken({ nonce: 'nope' }) },
      { ...base, idToken: appleToken({ iss: 'https://example.com' }) },
      { ...base, idToken: appleToken({ aud: 'other-client' }) },
      { ...base, idToken: appleToken({ aud: ['other-client'] }) },
      { ...base, idToken: appleToken({ exp: 1_700_000_000 }) },
      { ...base, idToken: appleToken({ sub: '' }) },
      { ...base, idToken: jwt(['nope']) },
    ]

    for (const input of rejected) {
      await expect(profileFromAppleSignIn(input)).resolves.toBeNull()
    }

    await expect(profileFromAppleSignIn({
      ...base,
      idToken: appleToken({ aud: ['apple-client', 'other'] }),
    })).resolves.toMatchObject({ subject: 'apple-sub' })
  })
})

describe('acceptSignedInPlayer', () => {
  it('stores the signed-in profile and adopts an existing guest id once', () => {
    const storage = memoryStorage({
      [PLAYER_SESSION_KEY]: JSON.stringify({
        id: GUEST_ID,
        displayName: 'Guest',
        anonymous: true,
        rated: false,
      }),
      notes: 'leave-me',
    })

    const profile = acceptSignedInPlayer(storage, {
      provider: 'google',
      subject: 'google-sub',
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
    }, () => {
      throw new Error('createId should not run')
    })

    expect(profile).toEqual({
      id: GUEST_ID,
      provider: 'google',
      subject: 'google-sub',
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
    })
    expect(JSON.parse(storage.getItem(OAUTH_PROFILE_KEY)!)).toEqual(profile)
    expect(storage.getItem(PLAYER_SESSION_KEY)).toContain(GUEST_ID)
    expect(storage.getItem('notes')).toBe('leave-me')
    expect(storage.getItem('user_id')).toBeNull()
    expect(loadSignedInProfile(storage)).toEqual(profile)
  })

  it('keeps the same id for the same account and gives the next account a new id', () => {
    const storage = memoryStorage({
      [PLAYER_SESSION_KEY]: JSON.stringify({ id: GUEST_ID }),
    })
    const identity = {
      provider: 'google' as const,
      subject: 'google-sub',
      displayName: 'Ada',
      email: 'ada@example.com' as string | null,
    }

    acceptSignedInPlayer(storage, identity, () => OTHER_ID)
    signOutProfile(storage)
    expect(loadSignedInProfile(storage)).toBeNull()
    expect(storage.getItem(PLAYER_SESSION_KEY)).toContain(GUEST_ID)

    const again = acceptSignedInPlayer(storage, {
      ...identity,
      displayName: 'Ada Lovelace',
    }, () => {
      throw new Error('createId should not run')
    })
    expect(again?.id).toBe(GUEST_ID)
    expect(again?.displayName).toBe('Ada Lovelace')

    const apple = acceptSignedInPlayer(storage, {
      provider: 'apple',
      subject: 'apple-sub',
      displayName: 'Grace',
      email: null,
    }, () => OTHER_ID)

    expect(apple?.id).toBe(OTHER_ID)
    expect(loadSignedInProfile(storage)?.provider).toBe('apple')
    expect(storage.getItem('user_id')).toBeNull()
  })

  it('does not adopt a guest id that is not a uuid and does not rewrite that session', () => {
    const raw = JSON.stringify({ id: 'legacy-guest', displayName: 'Guest' })
    const storage = memoryStorage({
      [PLAYER_SESSION_KEY]: raw,
      user_id: 'legacy-guest',
    })

    const profile = acceptSignedInPlayer(storage, {
      provider: 'apple',
      subject: 'apple-sub',
      displayName: 'Grace',
      email: null,
    }, () => OTHER_ID)

    expect(profile?.id).toBe(OTHER_ID)
    expect(storage.getItem(PLAYER_SESSION_KEY)).toBe(raw)
    expect(storage.getItem('user_id')).toBe('legacy-guest')
  })

  it('does not save a profile when the new id is invalid', () => {
    const storage = memoryStorage()

    expect(acceptSignedInPlayer(storage, {
      provider: 'google',
      subject: 'google-sub',
      displayName: 'Ada',
      email: null,
    }, () => 'nope')).toBeNull()
    expect(storage.getItem(OAUTH_PROFILE_KEY)).toBeNull()
    expect(storage.getItem(OAUTH_LINKS_KEY)).toBeNull()
  })

  it('drops a stored profile that is not a signed-in player and strips extra fields', () => {
    const storage = memoryStorage({
      [OAUTH_PROFILE_KEY]: JSON.stringify({
        id: GUEST_ID,
        provider: 'google',
        subject: 'google-sub',
        displayName: '  Ada   Lovelace  ',
        email: ' ada@example.com ',
        rated: true,
        anonymous: false,
      }),
    })

    expect(loadSignedInProfile(storage)).toEqual({
      id: GUEST_ID,
      provider: 'google',
      subject: 'google-sub',
      displayName: 'Ada Lovelace',
      email: 'ada@example.com',
    })
    expect(storage.getItem(OAUTH_PROFILE_KEY)).not.toContain('rated')
    expect(storage.getItem(OAUTH_PROFILE_KEY)).not.toContain('anonymous')

    storage.setItem(OAUTH_PROFILE_KEY, '{')
    expect(loadSignedInProfile(storage)).toBeNull()
    expect(storage.getItem(OAUTH_PROFILE_KEY)).toBeNull()
  })

  it('replaces a corrupt link map with the new account link', () => {
    const storage = memoryStorage({
      [OAUTH_LINKS_KEY]: '{',
      [PLAYER_SESSION_KEY]: '[]',
    })

    const profile = acceptSignedInPlayer(storage, {
      provider: 'google',
      subject: 'google-sub',
      displayName: 'Ada',
      email: null,
    }, () => THIRD_ID)

    expect(profile?.id).toBe(THIRD_ID)
    expect(JSON.parse(storage.getItem(OAUTH_LINKS_KEY)!)).toEqual({
      'google:google-sub': THIRD_ID,
    })
    expect(storage.getItem(PLAYER_SESSION_KEY)).toBe('[]')
  })

  it('sign-out removes the profile and keeps the account link', () => {
    const storage = memoryStorage()
    acceptSignedInPlayer(storage, {
      provider: 'google',
      subject: 'google-sub',
      displayName: 'Ada',
      email: null,
    }, () => GUEST_ID)

    signOutProfile(storage)

    expect(loadSignedInProfile(storage)).toBeNull()
    expect(storage.getItem(OAUTH_PROFILE_KEY)).toBeNull()
    expect(JSON.parse(storage.getItem(OAUTH_LINKS_KEY)!)).toEqual({
      'google:google-sub': GUEST_ID,
    })
  })
})
