import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'jest-axe'
import { beforeEach, describe, expect, it } from 'vitest'
import ChessGame from '../ChessGame'
import PlayerIdentity from '../PlayerIdentity'
import { PLAYER_SESSION_KEY, type PlayerStorage } from '../../utils/playerIdentity'

const ID = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'

function memoryStorage(initial: Record<string, string> = {}): PlayerStorage & {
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

describe('PlayerIdentity', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('shows a stored rating and RD when the player has one', () => {
    render(
      <PlayerIdentity
        storage={memoryStorage({
          [PLAYER_SESSION_KEY]: JSON.stringify({
            id: ID,
            displayName: 'Ada',
            anonymous: true,
            rated: false,
          }),
        })}
        standing={{ rating: 1500, rd: 350 }}
      />,
    )

    expect(screen.getByText('1500 [350]')).toBeInTheDocument()
    expect(screen.queryByText(/not rated/i)).not.toBeInTheDocument()
  })

  it('shows a new visit as an unrated guest', async () => {
    const { container } = render(<PlayerIdentity storage={memoryStorage()} />)

    expect(screen.getByRole('heading', { name: 'Playing as Guest' })).toBeInTheDocument()
    expect(screen.getByText(/not rated/i)).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('saves a display name and shows it again from the same session', async () => {
    const user = userEvent.setup()
    const storage = memoryStorage()
    const first = render(<PlayerIdentity storage={storage} />)

    await user.click(screen.getByRole('button', { name: 'Change name' }))
    const input = screen.getByLabelText('Display name')
    expect(input).toHaveFocus()
    await user.clear(input)
    await user.type(input, 'Ada')
    await user.click(screen.getByRole('button', { name: 'Save name' }))

    expect(screen.getByRole('heading', { name: 'Playing as Ada' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument()
    expect(storage.getItem(PLAYER_SESSION_KEY)).toContain('"displayName":"Ada"')

    first.unmount()
    render(<PlayerIdentity storage={storage} />)
    expect(screen.getByRole('heading', { name: 'Playing as Ada' })).toBeInTheDocument()
  })

  it('keeps the current name when the new name is blank or too long', async () => {
    const user = userEvent.setup()
    const storage = memoryStorage({
      [PLAYER_SESSION_KEY]: JSON.stringify({
        id: ID,
        displayName: 'Ada',
        anonymous: true,
        rated: false,
      }),
    })
    const { container } = render(<PlayerIdentity storage={storage} />)

    await user.click(screen.getByRole('button', { name: 'Change name' }))
    const input = screen.getByLabelText('Display name')
    await user.clear(input)
    await user.click(screen.getByRole('button', { name: 'Save name' }))

    expect(screen.getByRole('alert')).toHaveTextContent(/display name up to 32 characters/i)
    expect(screen.getByRole('heading', { name: 'Playing as Ada' })).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()

    await user.type(input, 'a'.repeat(33))
    await user.click(screen.getByRole('button', { name: 'Save name' }))
    expect(screen.getByRole('heading', { name: 'Playing as Ada' })).toBeInTheDocument()
    expect(storage.getItem(PLAYER_SESSION_KEY)).toContain('"displayName":"Ada"')
  })

  it('cancels an edit with Escape and with the Cancel button', async () => {
    const user = userEvent.setup()
    render(<PlayerIdentity storage={memoryStorage()} />)

    await user.click(screen.getByRole('button', { name: 'Change name' }))
    const input = screen.getByLabelText('Display name')
    await user.clear(input)
    await user.type(input, 'Nope')
    await user.keyboard('{Escape}')

    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Playing as Guest' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Change name' }))
    await user.type(screen.getByLabelText('Display name'), 'Nope')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Playing as Guest' })).toBeInTheDocument()
  })

  it('keeps the same player when the game is reset', async () => {
    const user = userEvent.setup()
    render(<ChessGame />)

    expect(screen.getByRole('heading', { name: 'Playing as Guest' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Change name' }))
    const input = screen.getByLabelText('Display name')
    await user.clear(input)
    await user.type(input, 'Ada')
    await user.click(screen.getByRole('button', { name: 'Save name' }))
    expect(screen.getByRole('heading', { name: 'Playing as Ada' })).toBeInTheDocument()

    await user.click(screen.getByLabelText(/e2\s+white pawn/i))
    await user.click(screen.getByLabelText(/e4\s+empty/i))
    expect(await screen.findByLabelText(/e4\s+white pawn/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reset game' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Reset Game' }))

    expect(await screen.findByLabelText(/e2\s+white pawn/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/e4\s+white pawn/i)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Playing as Ada' })).toBeInTheDocument()
  })
})
