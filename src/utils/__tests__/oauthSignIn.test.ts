import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SIGN_IN_CANCELLED,
  SIGN_IN_FAILED,
  SIGN_IN_UNAVAILABLE,
  SIGN_IN_UNVERIFIED,
} from '../oauthProfile'
import {
  APPLE_SCRIPT_SRC,
  GOOGLE_SCRIPT_SRC,
  GOOGLE_USERINFO_URL,
  createOAuthSecret,
  loadOAuthScript,
  signInWithApple,
  signInWithGoogle,
  type AppleSdk,
  type GoogleTokenSdk,
} from '../oauthSignIn'

const NOW = 1_700_000_000_000

function jwt(payload: object): string {
  const encode = (value: object) => btoa(JSON.stringify(value))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.sig`
}

function appleToken(nonce: string, exp = 9_999_999_999): string {
  return jwt({
    iss: 'https://appleid.apple.com',
    aud: 'apple-client',
    exp,
    nonce,
    sub: 'apple-sub',
    email: 'grace@example.com',
  })
}

describe('loadOAuthScript', () => {
  afterEach(() => {
    document.head.querySelectorAll('script').forEach((script) => script.remove())
  })

  it('loads a script once and resolves on load or rejects on error', async () => {
    const pending = loadOAuthScript(GOOGLE_SCRIPT_SRC)
    const scripts = document.head.querySelectorAll(`script[src="${GOOGLE_SCRIPT_SRC}"]`)
    expect(scripts).toHaveLength(1)
    ;(scripts[0] as HTMLScriptElement).onload?.(new Event('load'))
    await pending

    await loadOAuthScript(GOOGLE_SCRIPT_SRC)
    expect(document.head.querySelectorAll(`script[src="${GOOGLE_SCRIPT_SRC}"]`)).toHaveLength(1)

    const failing = loadOAuthScript(APPLE_SCRIPT_SRC)
    const apple = document.head.querySelector(`script[src="${APPLE_SCRIPT_SRC}"]`) as HTMLScriptElement
    apple.onerror?.(new Event('error'))
    await expect(failing).rejects.toThrow(/could not be loaded/i)
  })
})

describe('createOAuthSecret', () => {
  it('returns 16 random bytes as hex', () => {
    const secret = createOAuthSecret()
    expect(secret).toMatch(/^[0-9a-f]{32}$/)
    expect(createOAuthSecret()).not.toBe(secret)
  })
})

describe('signInWithGoogle', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    document.head.querySelectorAll('script').forEach((script) => script.remove())
  })

  function sdkThat(respond: (callback: (response: { access_token?: string; error?: string }) => void, error: (error: { type?: string }) => void) => void): GoogleTokenSdk {
    return {
      accounts: {
        oauth2: {
          initTokenClient(config) {
            return {
              requestAccessToken(override) {
                expect(override?.prompt).toBe('select_account')
                respond(config.callback, config.error_callback ?? (() => {}))
              },
            }
          },
        },
      },
    }
  }

  it('exchanges the popup token for a Google profile', async () => {
    const sdk = sdkThat((callback) => callback({ access_token: 'token-1' }))
    const fetchUserInfo = vi.fn(async (accessToken: string) => {
      expect(accessToken).toBe('token-1')
      return {
        sub: 'google-sub',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        email_verified: true,
      }
    })

    const attempt = await signInWithGoogle('google-client', {
      loadScript: async () => {},
      getSdk: () => sdk,
      fetchUserInfo,
    })

    expect(attempt).toEqual({
      ok: true,
      identity: {
        provider: 'google',
        subject: 'google-sub',
        displayName: 'Ada Lovelace',
        email: 'ada@example.com',
      },
    })
    expect(fetchUserInfo).toHaveBeenCalledTimes(1)
  })

  it('uses the page script and fetch when no substitutes are passed', async () => {
    const sdk = sdkThat((callback) => callback({ access_token: 'token-1' }))
    vi.stubGlobal('google', sdk)
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe(GOOGLE_USERINFO_URL)
      expect(init.headers).toMatchObject({ Authorization: 'Bearer token-1' })
      return {
        ok: true,
        json: async () => ({
          sub: 'google-sub',
          name: 'Ada',
          email: 'ada@example.com',
          email_verified: true,
        }),
      }
    }))

    const pending = signInWithGoogle('google-client')
    const script = document.head.querySelector(`script[src="${GOOGLE_SCRIPT_SRC}"]`) as HTMLScriptElement
    script.onload?.(new Event('load'))
    await expect(pending).resolves.toMatchObject({
      ok: true,
      identity: { provider: 'google', subject: 'google-sub', displayName: 'Ada' },
    })
  })

  it('reports cancel, failure, and a missing SDK without saving a token', async () => {
    const loadScript = async () => {}
    await expect(signInWithGoogle('google-client', {
      loadScript,
      getSdk: () => sdkThat((callback) => callback({ error: 'access_denied' })),
    })).resolves.toEqual({ ok: false, error: SIGN_IN_CANCELLED })

    await expect(signInWithGoogle('google-client', {
      loadScript,
      getSdk: () => sdkThat((_callback, error) => error({ type: 'popup_closed' })),
    })).resolves.toEqual({ ok: false, error: SIGN_IN_CANCELLED })

    await expect(signInWithGoogle('google-client', {
      loadScript,
      getSdk: () => sdkThat((_callback, error) => error({ type: 'popup_failed_to_open' })),
    })).resolves.toEqual({ ok: false, error: SIGN_IN_FAILED })

    await expect(signInWithGoogle('google-client', {
      loadScript,
      getSdk: () => sdkThat((callback) => callback({})),
      fetchUserInfo: async () => ({ sub: 'google-sub', name: 'Ada' }),
    })).resolves.toEqual({ ok: false, error: SIGN_IN_UNVERIFIED })

    await expect(signInWithGoogle('google-client', {
      loadScript,
      getSdk: () => sdkThat((callback) => callback({ access_token: 'token-1' })),
      fetchUserInfo: async () => {
        throw new Error('network')
      },
    })).resolves.toEqual({ ok: false, error: SIGN_IN_FAILED })

    await expect(signInWithGoogle('google-client', {
      loadScript,
      getSdk: () => sdkThat((callback) => callback({ access_token: 'token-1' })),
      fetchUserInfo: async () => ({ name: 'Ada' }),
    })).resolves.toEqual({ ok: false, error: SIGN_IN_UNVERIFIED })

    await expect(signInWithGoogle('google-client', {
      loadScript,
      getSdk: () => undefined,
    })).resolves.toEqual({ ok: false, error: SIGN_IN_UNAVAILABLE })

    await expect(signInWithGoogle('google-client', {
      loadScript: async () => {
        throw new Error('blocked')
      },
    })).resolves.toEqual({ ok: false, error: SIGN_IN_UNAVAILABLE })

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })))
    await expect(signInWithGoogle('google-client', {
      loadScript,
      getSdk: () => sdkThat((callback) => callback({ access_token: 'token-1' })),
    })).resolves.toEqual({ ok: false, error: SIGN_IN_FAILED })
    vi.unstubAllGlobals()
  })
})

describe('signInWithApple', () => {
  it('opens the Apple popup and keeps the name from the first authorization', async () => {
    let nonce = ''
    const sdk: AppleSdk = {
      auth: {
        init(config) {
          nonce = config.nonce
          expect(config).toMatchObject({
            clientId: 'apple-client',
            scope: 'name email',
            redirectURI: 'https://chess.example',
            usePopup: true,
            state: 'state-1',
          })
        },
        signIn: async () => ({
          authorization: { id_token: appleToken(nonce), state: 'state-1' },
          user: { name: { firstName: 'Grace', lastName: 'Hopper' }, email: 'other@example.com' },
        }),
      },
    }

    await expect(signInWithApple('apple-client', 'https://chess.example', {
      loadScript: async () => {},
      getSdk: () => sdk,
      createSecret: () => 'state-1',
      now: NOW,
    })).resolves.toEqual({
      ok: true,
      identity: {
        provider: 'apple',
        subject: 'apple-sub',
        displayName: 'Grace Hopper',
        email: 'grace@example.com',
      },
    })
  })

  it('maps a closed popup to cancel and any other rejection to failure', async () => {
    const closed: AppleSdk = {
      auth: {
        init() {},
        signIn: async () => {
          throw { error: 'popup_closed_by_user' }
        },
      },
    }
    await expect(signInWithApple('apple-client', 'https://chess.example', {
      loadScript: async () => {},
      getSdk: () => closed,
      createSecret: () => 'secret',
      now: NOW,
    })).resolves.toEqual({ ok: false, error: SIGN_IN_CANCELLED })

    const cancelled: AppleSdk = {
      auth: {
        init() {},
        signIn: async () => {
          throw { error: 'user_cancelled_authorize' }
        },
      },
    }
    await expect(signInWithApple('apple-client', 'https://chess.example', {
      loadScript: async () => {},
      getSdk: () => cancelled,
      createSecret: () => 'secret',
      now: NOW,
    })).resolves.toEqual({ ok: false, error: SIGN_IN_CANCELLED })

    const broken: AppleSdk = {
      auth: {
        init() {},
        signIn: async () => {
          throw { error: 'invalid_request' }
        },
      },
    }
    await expect(signInWithApple('apple-client', 'https://chess.example', {
      loadScript: async () => {},
      getSdk: () => broken,
      createSecret: () => 'secret',
      now: NOW,
    })).resolves.toEqual({ ok: false, error: SIGN_IN_FAILED })

    await expect(signInWithApple('apple-client', 'https://chess.example', {
      loadScript: async () => {
        throw new Error('blocked')
      },
    })).resolves.toEqual({ ok: false, error: SIGN_IN_UNAVAILABLE })

    await expect(signInWithApple('apple-client', 'https://chess.example', {
      loadScript: async () => {},
    })).resolves.toEqual({ ok: false, error: SIGN_IN_UNAVAILABLE })
  })

  it('uses the page Apple SDK and a fresh secret when no substitute is passed', async () => {
    let state = ''
    let nonce = ''
    const sdk: AppleSdk = {
      auth: {
        init(config) {
          state = config.state
          nonce = config.nonce
        },
        signIn: async () => ({
          authorization: {
            id_token: appleToken(nonce),
            state,
          },
          user: { name: { firstName: 'Grace', lastName: 'Hopper' } },
        }),
      },
    }
    vi.stubGlobal('AppleID', sdk)

    try {
      await expect(signInWithApple('apple-client', 'https://chess.example', {
        loadScript: async () => {},
      })).resolves.toMatchObject({
        ok: true,
        identity: { provider: 'apple', displayName: 'Grace Hopper' },
      })
      expect(state).toMatch(/^[0-9a-f]{32}$/)
      expect(nonce).toMatch(/^[0-9a-f]{32}$/)
      expect(nonce).not.toBe(state)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
