import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import GameControls from '../GameControls'
import ChessGame from '../ChessGame'
import { initialGameState } from '../../hooks/gameReducer'
import type { GameControlsProps } from '../../types/chess'

const handlers = (): Omit<GameControlsProps, 'gameState' | 'onLoadGame'> => ({
  onResetGame: vi.fn(),
  onUndoMove: vi.fn(),
  onRedoMove: vi.fn(),
  onToggleOrientation: vi.fn(),
  onToggleMode: vi.fn(),
  onSetAiSettings: vi.fn(),
  onPreviewMove: vi.fn(),
  onSetBoardTheme: vi.fn(),
  onRetryAI: vi.fn(),
})

describe('GameControls PGN', () => {
  it('exports the current game into the PGN field and the download link', async () => {
    const user = userEvent.setup()
    render(<GameControls {...handlers()} gameState={initialGameState} onLoadGame={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Export PGN' }))
    const field = screen.getByRole('textbox', { name: 'PGN' }) as HTMLTextAreaElement
    expect(field.value).toContain('[Result "*"]')
    expect(field.value).toContain('\n*\n')

    const href = screen.getByRole('link', { name: 'Download PGN' }).getAttribute('href') ?? ''
    expect(decodeURIComponent(href)).toContain('[Result "*"]')
    expect(decodeURIComponent(href)).not.toContain('e.p.')
  })

  it('imports pasted PGN and leaves the current game unchanged when the file has a variation', async () => {
    const user = userEvent.setup()
    const onLoadGame = vi.fn()
    render(<GameControls {...handlers()} gameState={initialGameState} onLoadGame={onLoadGame} />)

    const field = screen.getByRole('textbox', { name: 'PGN' })
    await user.type(field, '1. f3 e5 2. g4 Qh4#')
    await user.click(screen.getByRole('button', { name: 'Import PGN' }))
    expect(onLoadGame).toHaveBeenCalledTimes(1)
    expect(onLoadGame.mock.calls[0][0].moveHistory).toHaveLength(4)
    expect(screen.queryByRole('alert')).toBeNull()

    onLoadGame.mockClear()
    await user.clear(field)
    await user.type(field, '1. e4 e5 (1... c5) 2. Nf3 *')
    await user.click(screen.getByRole('button', { name: 'Import PGN' }))
    expect(onLoadGame).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Variations are not supported.')
  })

  it('imports a PGN file', async () => {
    const user = userEvent.setup()
    const onLoadGame = vi.fn()
    render(<GameControls {...handlers()} gameState={initialGameState} onLoadGame={onLoadGame} />)

    const file = new File(['1. e4 e5 *'], 'game.pgn', { type: 'text/plain' })
    await user.upload(screen.getByLabelText('Import PGN file'), file)
    await waitFor(() => expect(onLoadGame).toHaveBeenCalledTimes(1))
    expect(onLoadGame.mock.calls[0][0].moveHistory.map((move: { notation: string }) => move.notation)).toEqual(['e4', 'e5'])
    expect((screen.getByRole('textbox', { name: 'PGN' }) as HTMLTextAreaElement).value).toContain('1. e4 e5')
  })

  it('shows an error when the selected file cannot be read', async () => {
    const user = userEvent.setup()
    const onLoadGame = vi.fn()
    class BrokenReader {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      readAsText() {
        this.onerror?.()
      }
    }
    vi.stubGlobal('FileReader', BrokenReader)
    try {
      render(<GameControls {...handlers()} gameState={initialGameState} onLoadGame={onLoadGame} />)
      const file = new File(['1. e4 *'], 'game.pgn', { type: 'text/plain' })
      await user.upload(screen.getByLabelText('Import PGN file'), file)
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The PGN file could not be read.'))
      expect(onLoadGame).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('ChessGame PGN replay', () => {
  it('loads Fool\'s mate, steps back, and does not replace the game when import is rejected', async () => {
    const user = userEvent.setup()
    render(<ChessGame />)

    const field = screen.getByRole('textbox', { name: 'PGN' })
    await user.type(field, '1. f3 e5 2. g4 Qh4#')
    await user.click(screen.getByRole('button', { name: 'Import PGN' }))

    expect(screen.getByText('Qh4#')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Checkmate' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Undo move' }))
    expect(screen.queryByText('Qh4#')).not.toBeInTheDocument()
    expect(screen.getByText('g4')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Redo move' }))
    expect(screen.getByText('Qh4#')).toBeInTheDocument()

    await user.clear(field)
    await user.type(field, '1. d4 (1. e4) *')
    await user.click(screen.getByRole('button', { name: 'Import PGN' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Variations are not supported.')
    expect(screen.getByText('Qh4#')).toBeInTheDocument()
  })
})
