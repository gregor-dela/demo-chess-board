import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'jest-axe'
import { beforeEach, describe, expect, it } from 'vitest'
import ChessGame from '../ChessGame'
import OpeningTrainer from '../OpeningTrainer'
import { PLAYER_SESSION_KEY, type PlayerStorage } from '../../utils/playerIdentity'
import {
  OPENINGS,
  beginDrill,
  emptyProgress,
  loadOpeningProgress,
  saveOpeningProgress,
  submitAnswer,
  type OpeningId,
  type OpeningProgress,
} from '../../utils/openingFlashcards'

const DAY = 24 * 60 * 60 * 1000
const PLAYER_ID = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'
const OTHER_ID = 'b2c3d4e5-f6a7-4890-b123-456789abcdef'
const START = Date.UTC(2026, 0, 10, 12, 0, 0)

function memoryStorage(initial: Record<string, string> = {}): PlayerStorage & { items: Map<string, string> } {
  const items = new Map(Object.entries(initial))
  return {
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
}

function session(id: string, displayName = 'Guest'): string {
  return JSON.stringify({ id, displayName, anonymous: true, rated: false })
}

function storageFor(id: string, extra: Record<string, string> = {}) {
  return memoryStorage({ [PLAYER_SESSION_KEY]: session(id), ...extra })
}

const FIRST: [OpeningId, string][] = [
  ['italian', 'e4'],
  ['ruy-lopez', 'e4'],
  ['sicilian', 'c5'],
  ['queens-gambit', 'd4'],
  ['kings-indian', 'Nf6'],
]

function studyFirstCards(now: number): OpeningProgress {
  let progress = emptyProgress()
  for (const [openingId, san] of FIRST) {
    progress = submitAnswer(beginDrill(progress, openingId, now), san, now).progress
  }
  return progress
}

describe('OpeningTrainer', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('lists the five openings and the current streak', () => {
    const storage = storageFor(PLAYER_ID)
    saveOpeningProgress(storage, PLAYER_ID, studyFirstCards(Date.UTC(2026, 0, 10, 12)))

    render(<OpeningTrainer storage={storage} now={() => Date.UTC(2026, 0, 10, 18)} />)

    for (const opening of OPENINGS) {
      expect(screen.getByRole('button', { name: new RegExp(opening.name) })).toBeInTheDocument()
    }
    expect(screen.getByText('Streak: 1 day')).toBeInTheDocument()
    expect(screen.getByText(/choose an opening to drill/i)).toBeInTheDocument()
  })

  it('shows the Leitner box when the saved card is due again', async () => {
    const user = userEvent.setup()
    const storage = storageFor(PLAYER_ID)
    let drill = submitAnswer(beginDrill(emptyProgress(), 'sicilian', START), 'c5', START)
    const second = START + 2 * DAY
    drill = submitAnswer(beginDrill(drill.progress, 'sicilian', second), 'c5', second)
    saveOpeningProgress(storage, PLAYER_ID, drill.progress)

    render(<OpeningTrainer storage={storage} now={() => second + 4 * DAY} />)
    await user.click(screen.getByRole('button', { name: /Sicilian Defence/ }))
    expect(screen.getByText('Box 3')).toBeInTheDocument()
  })

  it('accepts the Sicilian reply, then waits until the next Leitner day', async () => {
    const user = userEvent.setup()
    const storage = storageFor(PLAYER_ID)
    const { unmount } = render(<OpeningTrainer storage={storage} now={() => START} />)

    await user.click(screen.getByRole('button', { name: /Sicilian Defence/ }))
    expect(screen.getByText('1. e4')).toBeInTheDocument()
    const reply = screen.getByRole('textbox', { name: /your reply/i })
    await user.type(reply, 'C5{Enter}')

    expect(screen.getByText('Correct.')).toBeInTheDocument()
    expect(screen.getByText(/Nothing due for Sicilian Defence/)).toHaveTextContent('2026-01-12')
    unmount()

    render(<OpeningTrainer storage={storage} now={() => START + 2 * DAY} />)
    await user.click(screen.getByRole('button', { name: /Sicilian Defence/ }))
    expect(screen.getByText('Box 2')).toBeInTheDocument()
  })

  it('shows the Sicilian move after a miss and does not promote the retry', async () => {
    const user = userEvent.setup()
    const storage = storageFor(PLAYER_ID)
    render(<OpeningTrainer storage={storage} now={() => START} />)

    await user.click(screen.getByRole('button', { name: /Sicilian Defence/ }))
    const reply = screen.getByRole('textbox', { name: /your reply/i })
    await user.type(reply, 'e5{Enter}')

    expect(screen.getByText('No, Sicilian Defence was c5. Try again?')).toBeInTheDocument()
    expect(screen.getByText('1. e4')).toBeInTheDocument()

    await user.type(screen.getByRole('textbox', { name: /your reply/i }), 'e6{Enter}')
    expect(screen.getByText('1. e4')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: /your reply/i }), '{Enter}')
    expect(screen.getByText('1. e4')).toBeInTheDocument()

    await user.type(screen.getByRole('textbox', { name: /your reply/i }), 'c5{Enter}')
    expect(screen.getByText('Correct.')).toBeInTheDocument()
    expect(screen.getByText(/Nothing due for Sicilian Defence/)).toHaveTextContent('2026-01-11')
  })

  it('retries a missed Italian move before the next card', async () => {
    const user = userEvent.setup()
    render(<OpeningTrainer storage={storageFor(PLAYER_ID)} now={() => START} />)

    const italian = screen.getByRole('button', { name: /Italian Game/ })
    await user.click(italian)
    await user.type(screen.getByRole('textbox', { name: /your reply/i }), 'e5{Enter}')
    expect(screen.getByText('Your move')).toBeInTheDocument()
    expect(screen.getByText('No, Italian Game was e4. Try again?')).toBeInTheDocument()

    await user.click(italian)
    expect(screen.getByText('Your move')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: /your reply/i }), 'e4{Enter}')
    expect(screen.getByText('1. e4 e5')).toBeInTheDocument()
  })

  it('leaves the game in place when the reply field takes undo', async () => {
    const user = userEvent.setup()
    render(<ChessGame />)

    await user.click(screen.getByLabelText(/e2\s+white pawn/i))
    await user.click(screen.getByLabelText(/e4\s+empty/i))
    expect(await screen.findByLabelText(/e4\s+white pawn/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Italian Game/ }))
    const reply = screen.getByRole('textbox', { name: /your reply/i })
    await user.type(reply, 'e5')
    reply.focus()
    fireEvent.keyDown(reply, { key: 'z', ctrlKey: true })

    expect(screen.getByLabelText(/e4\s+white pawn/i)).toBeInTheDocument()
  })

  it('drills the Ruy Lopez and Queen\'s Gambit replies in order', async () => {
    const user = userEvent.setup()
    render(<OpeningTrainer storage={storageFor(PLAYER_ID)} now={() => START} />)

    await user.click(screen.getByRole('button', { name: /Ruy Lopez/ }))
    expect(screen.getByText('Your move')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: /your reply/i }), 'e4{Enter}')
    expect(screen.getByText('1. e4 e5')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Queen's Gambit/ }))
    expect(screen.getByText('Your move')).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: /your reply/i }), 'd4{Enter}')
    expect(screen.getByText('1. d4 d5')).toBeInTheDocument()
  })

  it('keeps another guest on their own schedule', async () => {
    const user = userEvent.setup()
    const ada = storageFor(PLAYER_ID)
    const { unmount } = render(<OpeningTrainer storage={ada} now={() => START} />)
    await user.click(screen.getByRole('button', { name: /Sicilian Defence/ }))
    await user.type(screen.getByRole('textbox', { name: /your reply/i }), 'c5{Enter}')
    unmount()

    const other = storageFor(OTHER_ID)
    render(<OpeningTrainer storage={other} now={() => START} />)
    await user.click(screen.getByRole('button', { name: /Sicilian Defence/ }))
    expect(screen.getByText('1. e4')).toBeInTheDocument()
    expect(loadOpeningProgress(other, OTHER_ID).cards).toEqual({})
  })

  it('has no accessibility violations while a card is showing', async () => {
    const user = userEvent.setup()
    const { container } = render(<OpeningTrainer storage={storageFor(PLAYER_ID)} now={() => START} />)
    await user.click(screen.getByRole('button', { name: /Italian Game/ }))
    expect(await axe(container)).toHaveNoViolations()
  })

  it('is on the game panel', () => {
    render(<ChessGame />)
    expect(screen.getByRole('heading', { name: /opening flashcards/i })).toBeInTheDocument()
  })
})
