import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'jest-axe'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ChessGame from '../ChessGame'
import PlayerSignIn from '../PlayerSignIn'
import {
  OAUTH_PROFILE_KEY,
  PLAYER_SESSION_KEY,
  SIGN_IN_FAILED,
  type OAuthStorage,
} from '../../utils/oauthProfile'
import { signInWithApple, signInWithGoogle, type SignInAttempt } from '../../utils/oauthSignIn'

vi.mock('../../utils/oauthSignIn', async () => {
  const actual = await vi.importActual<typeof import('../../utils/oauthSignIn')>('../../utils/oauthSignIn')
  return {
    ...actual,
    signInWithGoogle: vi.fn(actual.signInWithGoogle),
    signInWithApple: vi.fn(actual.signInWithApple),
  }
})

const ID = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'

function memoryStorage(initial: Record<string, string> = {}): OAuthStorage & {
  getItem(key: string): string | null
} {
  const items = new Map(Object.entries(initial))
  return {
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
}

const googleIdentity = {
  provider: 'google' as const,
  subject: 'google-sub',
  displayName: 'Ada Lovelace',
  email: 'ada@example.com' as string | null,
}

describe('PlayerSignIn', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.unstubAllEnvs()
  })

  it('offers Google and Apple sign-in and has no accessibility violations', async () => {
    const { container } = render(<PlayerSignIn storage={memoryStorage()} />)

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Sign in with Apple' })).toBeEnabled()
    expect(screen.getByRole('status')).toHaveTextContent(/google or apple/i)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('explains when a provider is not configured', async () => {
    const user = userEvent.setup()
    const { container } = render(<PlayerSignIn
      storage={memoryStorage()}
      clientIds={{ google: '   ', apple: '' }}
    />)

    await user.click(screen.getByRole('button', { name: 'Sign in with Google' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Google sign-in is not configured.')
    expect(await axe(container)).toHaveNoViolations()

    await user.click(screen.getByRole('button', { name: 'Sign in with Apple' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Apple sign-in is not configured.')
  })

  it('signs in from the keyboard and signs out without dropping a guest session', async () => {
    const user = userEvent.setup()
    const storage = memoryStorage({
      [PLAYER_SESSION_KEY]: JSON.stringify({ id: ID, displayName: 'Guest' }),
    })
    let appleRedirect = ''
    render(<PlayerSignIn
      storage={storage}
      clientIds={{ google: 'google-client', apple: 'apple-client' }}
      signInWithGoogle={async () => ({ ok: true, identity: googleIdentity })}
      signInWithApple={async (_clientId, redirectUri) => {
        appleRedirect = redirectUri
        return { ok: false, error: SIGN_IN_FAILED }
      }}
    />)

    await user.tab()
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toHaveFocus()
    await user.keyboard('{Enter}')

    expect(await screen.findByRole('heading', { name: 'Playing as Ada Lovelace' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Signed in with Google.')
    expect(screen.getByText('ada@example.com')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sign in with Google' })).not.toBeInTheDocument()
    expect(storage.getItem(PLAYER_SESSION_KEY)).toContain(ID)
    expect(storage.getItem('user_id')).toBeNull()
    expect(storage.getItem(OAUTH_PROFILE_KEY)).toContain(ID)

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(storage.getItem(OAUTH_PROFILE_KEY)).toBeNull()
    expect(storage.getItem(PLAYER_SESSION_KEY)).toContain(ID)

    await user.click(screen.getByRole('button', { name: 'Sign in with Apple' }))
    expect(appleRedirect).toBe(window.location.origin)
    expect(screen.getByRole('alert')).toHaveTextContent(SIGN_IN_FAILED)
  })

  it('disables both buttons while sign-in is in progress', async () => {
    const user = userEvent.setup()
    let finish: (attempt: SignInAttempt) => void = () => {}
    render(<PlayerSignIn
      storage={memoryStorage()}
      clientIds={{ google: 'google-client', apple: 'apple-client' }}
      createId={() => ID}
      signInWithGoogle={() => new Promise((resolve) => {
        finish = resolve
      })}
    />)

    await user.click(screen.getByRole('button', { name: 'Sign in with Google' }))
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Sign in with Apple' })).toBeDisabled()

    finish({ ok: true, identity: { ...googleIdentity, email: null } })
    expect(await screen.findByRole('heading', { name: 'Playing as Ada Lovelace' })).toBeInTheDocument()
    expect(screen.queryByText('ada@example.com')).not.toBeInTheDocument()
  })

  it('reads configured client ids from the environment', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'from-env')
    const user = userEvent.setup()
    let clientId = ''
    render(<PlayerSignIn
      storage={memoryStorage()}
      createId={() => ID}
      signInWithGoogle={async (received) => {
        clientId = received
        return { ok: true, identity: googleIdentity }
      }}
    />)

    await user.click(screen.getByRole('button', { name: 'Sign in with Google' }))
    expect(clientId).toBe('from-env')
    expect(await screen.findByRole('heading', { name: 'Playing as Ada Lovelace' })).toBeInTheDocument()
  })

  it('reports a failed sign-in when the new player id is not usable', async () => {
    const user = userEvent.setup()
    render(<PlayerSignIn
      storage={memoryStorage()}
      clientIds={{ google: 'google-client' }}
      createId={() => 'nope'}
      signInWithGoogle={async () => ({ ok: true, identity: googleIdentity })}
    />)

    await user.click(screen.getByRole('button', { name: 'Sign in with Google' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(SIGN_IN_FAILED)
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('uses the browser providers when the panel does not pass a substitute', async () => {
    vi.mocked(signInWithGoogle).mockResolvedValueOnce({ ok: false, error: SIGN_IN_FAILED })
    vi.mocked(signInWithApple).mockResolvedValueOnce({ ok: false, error: SIGN_IN_FAILED })
    const user = userEvent.setup()
    render(<PlayerSignIn
      storage={memoryStorage()}
      clientIds={{ google: 'google-client', apple: 'apple-client' }}
    />)

    await user.click(screen.getByRole('button', { name: 'Sign in with Google' }))
    expect(signInWithGoogle).toHaveBeenCalledWith('google-client')
    expect(screen.getByRole('alert')).toHaveTextContent(SIGN_IN_FAILED)

    await user.click(screen.getByRole('button', { name: 'Sign in with Apple' }))
    expect(signInWithApple).toHaveBeenCalledWith('apple-client', window.location.origin)
  })

  it('keeps a signed-in profile on the board after the game is reset', async () => {
    const user = userEvent.setup()
    localStorage.setItem(OAUTH_PROFILE_KEY, JSON.stringify({
      id: ID,
      provider: 'apple',
      subject: 'apple-sub',
      displayName: 'Grace Hopper',
      email: null,
    }))

    render(<ChessGame />)
    expect(screen.getByRole('heading', { name: 'Playing as Grace Hopper' })).toBeInTheDocument()
    expect(screen.getByText('Signed in with Apple.')).toHaveAttribute('role', 'status')

    await user.click(screen.getByLabelText(/e2\s+white pawn/i))
    await user.click(screen.getByLabelText(/e4\s+empty/i))
    expect(await screen.findByLabelText(/e4\s+white pawn/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reset game' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Reset Game' }))

    expect(await screen.findByLabelText(/e2\s+white pawn/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/e4\s+white pawn/i)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Playing as Grace Hopper' })).toBeInTheDocument()
    expect(localStorage.getItem('user_id')).toBeNull()
    expect(localStorage.getItem(OAUTH_PROFILE_KEY)).toContain('Grace Hopper')
  })
})
