export interface Raster {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray
}

export interface PhotoReadOptions {
  readonly activeColor: 'w' | 'b'
  readonly blackAtBottom: boolean
}

export type PhotoReadResult =
  | { ok: true; fen: string }
  | { ok: false; error: string }

const PIECE_ROWS: Record<string, readonly string[]> = {
  p: ['........', '..####..', '.######.', '.######.', '..####..', '........', '........', '........'],
  r: ['#.#.#.#.', '#.#.#.#.', '#.#.#.#.', '#.#.#.#.', '#.#.#.#.', '#.#.#.#.', '#.#.#.#.', '#.#.#.#.'],
  n: ['.......#', '......##', '.....##.', '....##..', '...##...', '..##....', '.##.....', '#.......'],
  b: ['#......#', '.#....#.', '..#..#..', '...##...', '...##...', '..#..#..', '.#....#.', '#......#'],
  q: ['########', '........', '########', '........', '########', '........', '########', '........'],
  k: ['...##...', '...##...', '...##...', '########', '########', '...##...', '...##...', '...##...'],
}

const PIECE_TYPES = ['k', 'q', 'r', 'b', 'n', 'p'] as const

const maskFrom = (rows: readonly string[]): readonly number[] =>
  rows.join('').split('').map((cell) => (cell === '#' ? 1 : 0))

const PIECE_MASKS: Record<(typeof PIECE_TYPES)[number], readonly number[]> = {
  k: maskFrom(PIECE_ROWS.k),
  q: maskFrom(PIECE_ROWS.q),
  r: maskFrom(PIECE_ROWS.r),
  b: maskFrom(PIECE_ROWS.b),
  n: maskFrom(PIECE_ROWS.n),
  p: maskFrom(PIECE_ROWS.p),
}

const UNREADABLE = 'The board photo could not be read.'
const NO_BOARD = 'No chessboard was found in this photo.'
const UNKNOWN_PIECE = 'A piece in this photo could not be identified.'
const FOREGROUND = 30
const MIN_SIDE = 64
const MAX_EDGE = 480

interface Rgb {
  r: number
  g: number
  b: number
}

interface Grid {
  x: number
  y: number
  size: number
}

interface SquareMatch {
  score: number
  piece: string | null
  known: boolean
}

const distance = (left: Rgb, right: Rgb): number => {
  const red = left.r - right.r
  const green = left.g - right.g
  const blue = left.b - right.b
  return Math.hypot(red, green, blue)
}

const luminance = (color: Rgb): number => 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b

const median = (values: number[]): number => {
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[sorted.length >> 1]
}

const colorAt = (raster: Raster, x: number, y: number): Rgb | null => {
  if (x < 0 || y < 0 || x >= raster.width || y >= raster.height) return null
  const index = (y * raster.width + x) * 4
  return { r: raster.data[index], g: raster.data[index + 1], b: raster.data[index + 2] }
}

const medianColor = (colors: Rgb[]): Rgb => ({
  r: median(colors.map((color) => color.r)),
  g: median(colors.map((color) => color.g)),
  b: median(colors.map((color) => color.b)),
})

const checkerScore = (raster: Raster, grid: Grid): number => {
  if (grid.size < 8) return Number.NEGATIVE_INFINITY
  if (grid.x < 0 || grid.y < 0) return Number.NEGATIVE_INFINITY
  if (grid.x + grid.size * 8 > raster.width || grid.y + grid.size * 8 > raster.height) {
    return Number.NEGATIVE_INFINITY
  }
  const groups: Rgb[][] = [[], []]
  const inset = Math.max(1, Math.floor(grid.size * 0.1))
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const x = grid.x + file * grid.size
      const y = grid.y + rank * grid.size
      const corners: Rgb[] = []
      for (const [cornerX, cornerY] of [
        [x + inset, y + inset],
        [x + grid.size - 1 - inset, y + inset],
        [x + inset, y + grid.size - 1 - inset],
        [x + grid.size - 1 - inset, y + grid.size - 1 - inset],
      ]) {
        const color = colorAt(raster, cornerX, cornerY)
        if (!color) return Number.NEGATIVE_INFINITY
        corners.push(color)
      }
      groups[(rank + file) % 2].push(medianColor(corners))
    }
  }
  const mean = (colors: Rgb[]): Rgb => ({
    r: colors.reduce((sum, color) => sum + color.r, 0) / colors.length,
    g: colors.reduce((sum, color) => sum + color.g, 0) / colors.length,
    b: colors.reduce((sum, color) => sum + color.b, 0) / colors.length,
  })
  const light = mean(groups[0])
  const dark = mean(groups[1])
  const spread = (colors: Rgb[], center: Rgb) =>
    colors.reduce((sum, color) => sum + distance(color, center), 0) / colors.length
  return distance(light, dark) - spread(groups[0], light) - spread(groups[1], dark)
}

const shrunk = (raster: Raster): { raster: Raster; scale: number } => {
  const scale = Math.min(1, 160 / Math.max(raster.width, raster.height))
  const width = Math.max(1, Math.round(raster.width * scale))
  const height = Math.max(1, Math.round(raster.height * scale))
  if (width === raster.width && height === raster.height) return { raster, scale: 1 }
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sourceX = Math.min(raster.width - 1, Math.floor(x / scale))
      const sourceY = Math.min(raster.height - 1, Math.floor(y / scale))
      const target = (y * width + x) * 4
      const source = (sourceY * raster.width + sourceX) * 4
      data[target] = raster.data[source]
      data[target + 1] = raster.data[source + 1]
      data[target + 2] = raster.data[source + 2]
      data[target + 3] = 255
    }
  }
  return { raster: { width, height, data }, scale }
}

const coarseGrid = (raster: Raster): Grid | null => {
  const { raster: small, scale } = shrunk(raster)
  let best = { score: Number.NEGATIVE_INFINITY, x: 0, y: 0, size: 0 }
  const maxSize = Math.floor(Math.min(small.width, small.height) / 8)
  for (let size = 8; size <= maxSize; size++) {
    const step = 2
    for (let y = 0; y + size * 8 <= small.height; y += step) {
      for (let x = 0; x + size * 8 <= small.width; x += step) {
        const score = checkerScore(small, { x, y, size })
        if (score > best.score) best = { score, x, y, size }
      }
    }
  }
  if (best.score < 40) return null
  return {
    x: Math.round(best.x / scale),
    y: Math.round(best.y / scale),
    size: Math.max(8, Math.round(best.size / scale)),
  }
}

const dice = (left: readonly number[], right: readonly number[]): number => {
  let overlap = 0
  let leftCount = 0
  let rightCount = 0
  for (let index = 0; index < 64; index++) {
    if (left[index]) leftCount += 1
    if (right[index]) rightCount += 1
    if (left[index] && right[index]) overlap += 1
  }
  const total = leftCount + rightCount
  return total === 0 ? 0 : (2 * overlap) / total
}

const matchSquare = (raster: Raster, x: number, y: number, size: number): SquareMatch | null => {
  const inset = Math.max(1, Math.floor(size * 0.12))
  const corners: Rgb[] = []
  for (const [cornerX, cornerY] of [
    [x + inset, y + inset],
    [x + size - 1 - inset, y + inset],
    [x + inset, y + size - 1 - inset],
    [x + size - 1 - inset, y + size - 1 - inset],
  ]) {
    const color = colorAt(raster, cornerX, cornerY)
    if (!color) return null
    corners.push(color)
  }
  const board = medianColor(corners)
  const inner = Math.floor(size * 0.25)
  const span = size - inner * 2
  if (span < 8) return null
  const mask = new Array<number>(64).fill(0)
  const luminances: number[] = []
  let samples = 0
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      let hits = 0
      let total = 0
      const x1 = x + inner + Math.floor((col * span) / 8)
      const x2 = x + inner + Math.floor(((col + 1) * span) / 8)
      const y1 = y + inner + Math.floor((row * span) / 8)
      const y2 = y + inner + Math.floor(((row + 1) * span) / 8)
      for (let yy = y1; yy < y2; yy++) {
        for (let xx = x1; xx < x2; xx++) {
          const color = colorAt(raster, xx, yy)
          if (!color) return null
          total += 1
          samples += 1
          if (distance(color, board) > FOREGROUND) {
            hits += 1
            luminances.push(luminance(color))
          }
        }
      }
      mask[row * 8 + col] = total > 0 && hits / total >= 0.5 ? 1 : 0
    }
  }
  if (samples === 0 || luminances.length / samples < 0.08) {
    return { score: 1, piece: null, known: true }
  }
  let bestType: (typeof PIECE_TYPES)[number] = 'p'
  let best = -1
  let second = -1
  for (const type of PIECE_TYPES) {
    const score = dice(mask, PIECE_MASKS[type])
    if (score > best) {
      second = best
      best = score
      bestType = type
    } else if (score > second) {
      second = score
    }
  }
  const known = best >= 0.82 && best - second >= 0.15
  const color = median(luminances) >= 128 ? bestType.toUpperCase() : bestType
  return { score: best, piece: known ? color : null, known }
}

const readKnownGrid = (
  raster: Raster,
  grid: Grid
): { fit: number; squares: SquareMatch[]; unknown: boolean } | null => {
  if (checkerScore(raster, grid) < 40) return null
  const squares: SquareMatch[] = []
  let fit = 0
  let unknown = false
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const match = matchSquare(raster, grid.x + file * grid.size, grid.y + rank * grid.size, grid.size)
      if (!match) return null
      if (!match.known) unknown = true
      squares.push(match)
      fit += match.score
    }
  }
  return { fit, squares, unknown }
}

type PlacedGrid = { fit: number; grid: Grid; squares: SquareMatch[] }

const alignedGrid = (
  raster: Raster,
  seed: Grid
): { grid: Grid; squares: SquareMatch[]; unknown: boolean } | null => {
  let best: PlacedGrid | null = null
  let sawUnknown = false
  const candidates: Grid[] = []
  for (let sizeDelta = -1; sizeDelta <= 1; sizeDelta++) {
    for (let yDelta = -4; yDelta <= 4; yDelta++) {
      for (let xDelta = -4; xDelta <= 4; xDelta++) {
        candidates.push({ x: seed.x + xDelta, y: seed.y + yDelta, size: seed.size + sizeDelta })
      }
    }
  }
  for (let sizeDelta = -1; sizeDelta <= 1; sizeDelta++) {
    const size = seed.size + sizeDelta
    for (const dy of [-size, 0, size]) {
      for (const dx of [-size, 0, size]) {
        if (dx === 0 && dy === 0) continue
        candidates.push({ x: seed.x + dx, y: seed.y + dy, size })
      }
    }
  }
  for (const candidate of candidates) {
    const read = readKnownGrid(raster, candidate)
    if (!read) continue
    if (read.unknown) {
      sawUnknown = true
      continue
    }
    if (!best || read.fit > best.fit) {
      best = { fit: read.fit, grid: candidate, squares: read.squares }
    }
  }
  if (best && best.fit >= 50) return { grid: best.grid, squares: best.squares, unknown: false }
  if (sawUnknown) return { grid: seed, squares: [], unknown: true }
  return null
}

const oneKingEach = (pieces: Array<Array<string | null>>): boolean => {
  let whiteKings = 0
  let blackKings = 0
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const piece = pieces[rank][file]
      if (piece === 'K') whiteKings += 1
      if (piece === 'k') blackKings += 1
      if ((piece === 'P' || piece === 'p') && (rank === 0 || rank === 7)) return false
    }
  }
  return whiteKings === 1 && blackKings === 1
}

const castling = (pieces: Array<Array<string | null>>): string => {
  const is = (piece: string, rank: number, file: number) => pieces[rank][file] === piece
  let rights = ''
  if (is('K', 7, 4) && is('R', 7, 7)) rights += 'K'
  if (is('K', 7, 4) && is('R', 7, 0)) rights += 'Q'
  if (is('k', 0, 4) && is('r', 0, 7)) rights += 'k'
  if (is('k', 0, 4) && is('r', 0, 0)) rights += 'q'
  return rights || '-'
}

const placement = (pieces: Array<Array<string | null>>): string =>
  pieces
    .map((rank) => {
      let text = ''
      let empty = 0
      for (const piece of rank) {
        if (!piece) {
          empty += 1
          continue
        }
        if (empty > 0) {
          text += String(empty)
          empty = 0
        }
        text += piece
      }
      if (empty > 0) text += String(empty)
      return text
    })
    .join('/')

const limitedSize = (width: number, height: number): { width: number; height: number } => {
  const edge = Math.max(width, height)
  if (edge <= MAX_EDGE || edge === 0) return { width, height }
  const scale = MAX_EDGE / edge
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * Prebere pokončno fotografijo šahovnice v FEN. Stran na potezi in orientacija
 * nista na sliki, zato ju poda klicatelj. Ura in en passant ostaneta prazna.
 */
export const rasterToFen = (raster: Raster, options: PhotoReadOptions): PhotoReadResult => {
  if (raster.width < MIN_SIDE || raster.height < MIN_SIDE || raster.data.length !== raster.width * raster.height * 4) {
    return { ok: false, error: UNREADABLE }
  }
  const seed = coarseGrid(raster)
  if (!seed) return { ok: false, error: NO_BOARD }
  const aligned = alignedGrid(raster, seed)
  if (!aligned) return { ok: false, error: NO_BOARD }
  if (aligned.unknown) return { ok: false, error: UNKNOWN_PIECE }
  const pieces = Array.from({ length: 8 }, () => Array<string | null>(8).fill(null))
  for (let index = 0; index < aligned.squares.length; index++) {
    const square = aligned.squares[index]
    if (!square.known) return { ok: false, error: UNKNOWN_PIECE }
    const imageRank = Math.floor(index / 8)
    const imageFile = index % 8
    const rank = options.blackAtBottom ? 7 - imageRank : imageRank
    const file = options.blackAtBottom ? 7 - imageFile : imageFile
    pieces[rank][file] = square.piece
  }
  if (!oneKingEach(pieces)) return { ok: false, error: NO_BOARD }
  // Kralj in trdnjava na začetnih poljih obdržita pravico do rokade. Fotografija nima zgodovine potez.
  const fen = `${placement(pieces)} ${options.activeColor} ${castling(pieces)} - 0 1`
  return { ok: true, fen }
}

const IMAGE_FILE = 'Choose an image file.'

const decodeImage = (file: File): Promise<Raster> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    const finish = (error?: unknown) => {
      URL.revokeObjectURL(url)
      if (error) reject(error)
    }
    image.onload = () => {
      try {
        const width = image.naturalWidth || image.width
        const height = image.naturalHeight || image.height
        const canvas = document.createElement('canvas')
        const fittedSize = limitedSize(width, height)
        canvas.width = fittedSize.width
        canvas.height = fittedSize.height
        const context = canvas.getContext('2d')
        if (!context || fittedSize.width < 1 || fittedSize.height < 1) {
          finish(new Error(UNREADABLE))
          return
        }
        context.drawImage(image, 0, 0, fittedSize.width, fittedSize.height)
        const imageData = context.getImageData(0, 0, fittedSize.width, fittedSize.height)
        URL.revokeObjectURL(url)
        resolve({ width: imageData.width, height: imageData.height, data: imageData.data })
      } catch (error) {
        finish(error)
      }
    }
    image.onerror = () => finish(new Error(UNREADABLE))
    image.src = url
  })

export const fenFromImageFile = async (file: File, options: PhotoReadOptions): Promise<PhotoReadResult> => {
  if (!file.type.startsWith('image/')) return { ok: false, error: IMAGE_FILE }
  try {
    return rasterToFen(await decodeImage(file), options)
  } catch {
    return { ok: false, error: UNREADABLE }
  }
}
