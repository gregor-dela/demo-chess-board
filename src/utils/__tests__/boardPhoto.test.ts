import { afterEach, describe, expect, it, vi } from 'vitest'
import { fenFromImageFile, rasterToFen, type Raster } from '../boardPhoto'
import { flat, hex, paintBoard, THEMES } from './boardPhotoPaint'

const DIAGRAMS: Array<[string, string, keyof typeof THEMES, 'w' | 'b', string]> = [
  [
    'starting position',
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR',
    'emerald',
    'w',
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  ],
  [
    "scholar's mate",
    'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR',
    'classic',
    'b',
    'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 1',
  ],
  [
    'Kiwipete',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R',
    'ocean',
    'w',
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  ],
  [
    'king and queen',
    '4k3/8/8/8/8/8/8/3QK3',
    'amethyst',
    'w',
    '4k3/8/8/8/8/8/8/3QK3 w - - 0 1',
  ],
  [
    'kingside rook',
    '4k3/8/8/8/8/8/8/4K2R',
    'slate',
    'w',
    '4k3/8/8/8/8/8/8/4K2R w K - 0 1',
  ],
]

describe('rasterToFen', () => {
  it.each(DIAGRAMS)('reads the %s diagram', (_name, placement, theme, activeColor, fen) => {
    const [light, dark] = THEMES[theme]
    const raster = paintBoard(placement, light, dark)
    expect(rasterToFen(raster, { activeColor, blackAtBottom: false })).toEqual({ ok: true, fen })
  })

  it('turns the board around when black is at the bottom of the photo', () => {
    const [light, dark] = THEMES.emerald
    const placement = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'
    const raster = paintBoard(placement, light, dark, true)
    expect(rasterToFen(raster, { activeColor: 'w', blackAtBottom: true })).toEqual({
      ok: true,
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    })
    expect(rasterToFen(raster, { activeColor: 'w', blackAtBottom: false })).toEqual({
      ok: true,
      fen: 'RNBKQBNR/PPPPPPPP/8/8/8/8/pppppppp/rnbkqbnr w - - 0 1',
    })
  })

  it('uses the side to move chosen by the caller', () => {
    const [light, dark] = THEMES.emerald
    const raster = paintBoard('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', light, dark)
    expect(rasterToFen(raster, { activeColor: 'b', blackAtBottom: false })).toEqual({
      ok: true,
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1',
    })
  })

  it('rejects a photo that has no chessboard', () => {
    expect(rasterToFen(flat(hex('#94a3b8'), 90, 90), { activeColor: 'w', blackAtBottom: false })).toEqual({
      ok: false,
      error: 'No chessboard was found in this photo.',
    })
  })

  it('rejects a photo that is too small to be a board', () => {
    expect(rasterToFen(flat(hex('#94a3b8'), 20, 20), { activeColor: 'w', blackAtBottom: false })).toEqual({
      ok: false,
      error: 'The board photo could not be read.',
    })
  })

  it('rejects a raster whose pixels do not match its size', () => {
    expect(rasterToFen({ width: 40, height: 40, data: new Uint8ClampedArray(8) }, { activeColor: 'w', blackAtBottom: false })).toEqual({
      ok: false,
      error: 'The board photo could not be read.',
    })
  })

  it('reads a shifted larger copy of the starting position as that position', () => {
    const [light, dark] = THEMES.emerald
    const source = paintBoard('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', light, dark)
    const scale = 2
    const originX = 4
    const originY = 16
    const width = originX + source.width * scale + 8
    const height = originY + source.height * scale + 8
    const data = new Uint8ClampedArray(width * height * 4)
    for (let index = 0; index < data.length; index += 4) {
      data[index] = 148
      data[index + 1] = 148
      data[index + 2] = 148
      data[index + 3] = 255
    }
    for (let y = 0; y < source.height * scale; y++) {
      for (let x = 0; x < source.width * scale; x++) {
        const sourceIndex = (Math.floor(y / scale) * source.width + Math.floor(x / scale)) * 4
        const target = ((originY + y) * width + (originX + x)) * 4
        data[target] = source.data[sourceIndex]
        data[target + 1] = source.data[sourceIndex + 1]
        data[target + 2] = source.data[sourceIndex + 2]
        data[target + 3] = 255
      }
    }
    expect(rasterToFen({ width, height, data }, { activeColor: 'w', blackAtBottom: false })).toEqual({
      ok: true,
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    })
  })

  it('rejects a diagram when a square is not a known piece', () => {
    const [light, dark] = THEMES.emerald
    const raster = paintBoard('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', light, dark)
    const square = 32
    const x = 16 + 22 + 4 * square + 8
    const y = 22 + 4 + 4 * square + 8
    for (let row = 0; row < 16; row++) {
      for (let col = 0; col < 16; col++) {
        const index = ((y + row) * raster.width + (x + col)) * 4
        const on = (row + col) % 2 === 0
        raster.data[index] = on ? 0 : 255
        raster.data[index + 1] = on ? 255 : 0
        raster.data[index + 2] = 0
      }
    }
    expect(rasterToFen(raster, { activeColor: 'w', blackAtBottom: false })).toEqual({
      ok: false,
      error: 'A piece in this photo could not be identified.',
    })
  })
})

describe('fenFromImageFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const options = { activeColor: 'w' as const, blackAtBottom: false }

  it('rejects a file that is not an image', async () => {
    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    await expect(fenFromImageFile(file, options)).resolves.toEqual({
      ok: false,
      error: 'Choose an image file.',
    })
  })

  it('reads the starting position from decoded image pixels', async () => {
    const [light, dark] = THEMES.emerald
    const raster = paintBoard('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', light, dark)
    stubDecodedImage(raster)
    const file = new File([new Uint8Array([1, 2, 3])], 'board.png', { type: 'image/png' })
    await expect(fenFromImageFile(file, options)).resolves.toEqual({
      ok: true,
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    })
  })

  it('reports a photo when the canvas cannot be read', async () => {
    stubDecodedImage(flat(hex('#ffffff'), 80, 80))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const file = new File([new Uint8Array([1])], 'board.png', { type: 'image/png' })
    await expect(fenFromImageFile(file, options)).resolves.toEqual({
      ok: false,
      error: 'The board photo could not be read.',
    })
  })

  it('shrinks a very large photo before reading its pixels', async () => {
    const [light, dark] = THEMES.emerald
    const raster = paintBoard('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR', light, dark)
    let drawnWidth = 0
    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:board',
      revokeObjectURL: () => undefined,
    })
    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      naturalWidth = 2400
      naturalHeight = 1800
      set src(_value: string) {
        this.onload?.()
      }
    }
    vi.stubGlobal('Image', FakeImage)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      drawnWidth = this.width
      return {
        drawImage: () => undefined,
        getImageData: () => ({ width: raster.width, height: raster.height, data: raster.data }),
      } as unknown as CanvasRenderingContext2D
    })
    const file = new File([new Uint8Array([1])], 'phone.png', { type: 'image/png' })
    await expect(fenFromImageFile(file, options)).resolves.toEqual({
      ok: true,
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    })
    expect(drawnWidth).toBeLessThanOrEqual(480)
    expect(drawnWidth).toBeGreaterThan(0)
  })

  it('reports a photo that the browser cannot decode', async () => {
    stubDecodedImage(null)
    const file = new File([new Uint8Array([1])], 'board.png', { type: 'image/png' })
    await expect(fenFromImageFile(file, options)).resolves.toEqual({
      ok: false,
      error: 'The board photo could not be read.',
    })
  })
})

const stubDecodedImage = (raster: Raster | null) => {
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
