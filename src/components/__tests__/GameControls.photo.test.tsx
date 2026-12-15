import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ChessGame from '../ChessGame'
import type { Raster } from '../../utils/boardPhoto'
import { paintBoard, THEMES } from '../../utils/__tests__/boardPhotoPaint'

const SCHOLAR = 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR'
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'

const installDecoder = (raster: Raster | null) => {
  vi.stubGlobal('URL', {
    createObjectURL: () => 'blob:board',
    revokeObjectURL: () => undefined,
  })
  class FakeImage {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    naturalWidth = raster?.width ?? 0
    naturalHeight = raster?.height ?? 0
    set src(_value: string) {
      if (raster) this.onload?.()
      else this.onerror?.()
    }
  }
  vi.stubGlobal('Image', FakeImage)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    if (!raster) return null
    return {
      drawImage: () => undefined,
      getImageData: () => ({ width: raster.width, height: raster.height, data: raster.data }),
    } as unknown as CanvasRenderingContext2D
  })
}

const upload = async (name: string) => {
  const user = userEvent.setup()
  const input = screen.getByLabelText('Board photo', { selector: 'input' })
  await user.upload(input, new File([new Uint8Array([1])], name, { type: 'image/png' }))
  await user.click(screen.getByRole('button', { name: 'Load photo' }))
  return user
}

describe('board photo', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('clears the loaded photo after reset and after a PGN import', async () => {
    render(<ChessGame />)
    const [light, dark] = THEMES.emerald
    installDecoder(paintBoard(START, light, dark))
    const user = userEvent.setup()
    await upload('start.png')
    expect(await screen.findByText(`Loaded ${START} w KQkq - 0 1`)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reset game' }))
    await user.click(await screen.findByRole('button', { name: 'Reset Game' }))
    expect(screen.queryByText(/Loaded rnbqkbnr/)).not.toBeInTheDocument()

    installDecoder(paintBoard(START, light, dark))
    await upload('start-again.png')
    expect(await screen.findByText(`Loaded ${START} w KQkq - 0 1`)).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: 'PGN' }), '1. e4 *')
    await user.click(screen.getByRole('button', { name: 'Import PGN' }))
    expect(screen.queryByText(/Loaded rnbqkbnr/)).not.toBeInTheDocument()
    expect(screen.getByText('e4')).toBeInTheDocument()
  })

  it('asks for a photo before one is chosen', async () => {
    const user = userEvent.setup()
    render(<ChessGame />)
    await user.click(screen.getByRole('button', { name: 'Load photo' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a board photo first.')
  })

  it('loads a photographed mate and keeps that position when the next photo cannot be read', async () => {
    render(<ChessGame />)
    const [light, dark] = THEMES.classic
    installDecoder(paintBoard(SCHOLAR, light, dark))
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Side to move'), 'b')
    await upload('mate.png')

    expect(await screen.findByRole('heading', { name: 'Checkmate' })).toBeInTheDocument()
    expect(screen.getByLabelText('f7 white queen')).toBeInTheDocument()
    expect(screen.getByText(`Loaded ${SCHOLAR} b KQkq - 0 1`)).toBeInTheDocument()

    installDecoder(null)
    await upload('bad.png')
    expect(await screen.findByRole('alert')).toHaveTextContent('The board photo could not be read.')
    expect(screen.getByRole('heading', { name: 'Checkmate' })).toBeInTheDocument()
    expect(screen.getByLabelText('f7 white queen')).toBeInTheDocument()
  })

  it('reads a photo taken from black side when that option is set', async () => {
    render(<ChessGame />)
    const [light, dark] = THEMES.emerald
    installDecoder(paintBoard(START, light, dark, true))
    const user = userEvent.setup()
    await user.click(screen.getByRole('checkbox', { name: 'Black at the bottom' }))
    await upload('from-black.png')

    expect(await screen.findByLabelText('a1 white rook')).toBeInTheDocument()
    expect(screen.getByLabelText('e8 black king')).toBeInTheDocument()
    expect(screen.getByText(`Loaded ${START} w KQkq - 0 1`)).toBeInTheDocument()
  })

  it('keeps the later photo when an earlier read finishes last', async () => {
    const [light, dark] = THEMES.classic
    const rasters = [paintBoard(SCHOLAR, light, dark), paintBoard(START, THEMES.emerald[0], THEMES.emerald[1])]
    const pending: Array<() => void> = []
    let created = 0
    let active: Raster | null = null
    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:board',
      revokeObjectURL: () => undefined,
    })
    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      naturalWidth = 0
      naturalHeight = 0
      private readonly raster = rasters[created++]
      set src(_value: string) {
        pending.push(() => {
          active = this.raster
          this.naturalWidth = this.raster.width
          this.naturalHeight = this.raster.height
          this.onload?.()
        })
      }
    }
    vi.stubGlobal('Image', FakeImage)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
      drawImage: () => undefined,
      getImageData: () => ({ width: active?.width ?? 0, height: active?.height ?? 0, data: active?.data ?? new Uint8ClampedArray() }),
    }) as unknown as CanvasRenderingContext2D)

    const user = userEvent.setup()
    render(<ChessGame />)
    await user.selectOptions(screen.getByLabelText('Side to move'), 'b')
    await user.upload(screen.getByLabelText('Board photo', { selector: 'input' }), new File([new Uint8Array([1])], 'first.png', { type: 'image/png' }))
    await user.click(screen.getByRole('button', { name: 'Load photo' }))
    await user.selectOptions(screen.getByLabelText('Side to move'), 'w')
    await user.upload(screen.getByLabelText('Board photo', { selector: 'input' }), new File([new Uint8Array([2])], 'second.png', { type: 'image/png' }))
    await user.click(screen.getByRole('button', { name: 'Load photo' }))

    pending[1]()
    expect(await screen.findByLabelText('e2 white pawn')).toBeInTheDocument()
    await act(async () => {
      pending[0]()
    })
    expect(screen.queryByRole('heading', { name: 'Checkmate' })).not.toBeInTheDocument()
    expect(screen.getByText(`Loaded ${START} w KQkq - 0 1`)).toBeInTheDocument()
  })
})
