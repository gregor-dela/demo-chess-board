import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import ChessGame from '../ChessGame'
import type { FilePort } from '../../shell/files'

const port = (): FilePort => ({
  openText: vi.fn(),
  saveText: vi.fn().mockResolvedValue({ ok: true, path: 'game.pgn' }),
  exportArchive: vi.fn().mockResolvedValue({ ok: false, code: 'unavailable' }),
})

describe('ChessGame PGN file actions', () => {
  it('opens a PGN and shows the loaded moves', async () => {
    const user = userEvent.setup()
    const files = port()
    vi.mocked(files.openText).mockResolvedValue({ ok: true, text: '1. e4 e5 *\n' })
    render(<ChessGame filePort={files} />)

    await user.click(screen.getByRole('button', { name: 'Open PGN' }))

    expect(await screen.findByText('e4')).toBeInTheDocument()
    expect(screen.getByText('e5')).toBeInTheDocument()
    expect(screen.queryByText('No moves yet')).not.toBeInTheDocument()
  })

  it('leaves the board unchanged when the file has an illegal move', async () => {
    const user = userEvent.setup()
    const files = port()
    vi.mocked(files.openText).mockResolvedValue({ ok: true, text: '1. e4 Ne9 *\n' })
    render(<ChessGame filePort={files} />)

    await user.click(screen.getByRole('button', { name: 'Open PGN' }))

    expect(await screen.findByText('That file has a move this board cannot play.')).toBeInTheDocument()
    expect(screen.getByText('No moves yet')).toBeInTheDocument()
  })

  it('saves the current game as PGN text', async () => {
    const user = userEvent.setup()
    const files = port()
    render(<ChessGame filePort={files} />)

    await user.click(screen.getByRole('button', { name: 'Save PGN' }))

    expect(files.saveText).toHaveBeenCalledWith(expect.stringContaining('[Event "Demo Chess Board"]'), 'game.pgn')
    expect(files.saveText).toHaveBeenCalledWith(expect.stringContaining('[Result "*"]'), 'game.pgn')
  })

  it('reports that a browser export archive is not available', async () => {
    const user = userEvent.setup()
    const files = port()
    render(<ChessGame filePort={files} />)

    await user.click(screen.getByRole('button', { name: 'Export archive' }))

    expect(await screen.findByText('Export archive is available in the desktop app.')).toBeInTheDocument()
  })

  it('runs the same open action from the desktop menu', async () => {
    const files = port()
    vi.mocked(files.openText).mockResolvedValue({ ok: true, text: '1. d4 *\n' })
    let emit: (id: string) => void = () => {}
    render(<ChessGame filePort={files} menuSubscribe={(handler) => { emit = handler; return () => {} }} />)

    await act(async () => {
      emit('open-pgn')
    })

    expect(await screen.findByText('d4')).toBeInTheDocument()

    await act(async () => {
      emit('save-pgn')
      emit('export-archive')
      emit('quit')
    })
    expect(files.saveText).toHaveBeenCalled()
    expect(files.exportArchive).toHaveBeenCalled()
    expect(vi.mocked(files.openText)).toHaveBeenCalledTimes(1)
  })
})
