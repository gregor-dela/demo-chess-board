import type { Raster } from '../boardPhoto'

interface Rgb {
  r: number
  g: number
  b: number
}

const SHAPES: Record<string, readonly string[]> = {
  p: ['........', '..####..', '.######.', '.######.', '..####..', '........', '........', '........'],
  r: ['#.#.#.#.', '#.#.#.#.', '#.#.#.#.', '#.#.#.#.', '#.#.#.#.', '#.#.#.#.', '#.#.#.#.', '#.#.#.#.'],
  n: ['.......#', '......##', '.....##.', '....##..', '...##...', '..##....', '.##.....', '#.......'],
  b: ['#......#', '.#....#.', '..#..#..', '...##...', '...##...', '..#..#..', '.#....#.', '#......#'],
  q: ['########', '........', '########', '........', '########', '........', '########', '........'],
  k: ['...##...', '...##...', '...##...', '########', '########', '...##...', '...##...', '...##...'],
}

export const hex = (value: string): Rgb => ({
  r: Number.parseInt(value.slice(1, 3), 16),
  g: Number.parseInt(value.slice(3, 5), 16),
  b: Number.parseInt(value.slice(5, 7), 16),
})

export const THEMES = {
  emerald: [hex('#eeeed2'), hex('#769656')],
  classic: [hex('#d8c3a5'), hex('#5d4037')],
  ocean: [hex('#dee3e6'), hex('#4b7399')],
  amethyst: [hex('#e8e0f5'), hex('#7c5cbf')],
  slate: [hex('#cbd5e1'), hex('#475569')],
} as const

export const paintBoard = (placement: string, light: Rgb, dark: Rgb, blackAtBottom = false): Raster => {
  const square = 32
  const margin = 22
  const bar = 16
  const noise = 5
  const width = bar + margin + square * 8 + margin
  const height = margin + square * 8 + margin + 10
  const data = new Uint8ClampedArray(width * height * 4)
  const page = hex('#94a3b8')
  const side = hex('#1e293b')
  const set = (x: number, y: number, color: Rgb, seed: number) => {
    const jitter = (Math.abs(Math.imul(x, 17) + Math.imul(y, 31) + seed) % (noise * 2 + 1)) - noise
    const index = (y * width + x) * 4
    data[index] = Math.max(0, Math.min(255, color.r + jitter))
    data[index + 1] = Math.max(0, Math.min(255, color.g + jitter))
    data[index + 2] = Math.max(0, Math.min(255, color.b + (jitter % 3)))
    data[index + 3] = 255
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) set(x, y, x < bar ? side : page, 1)
  }
  const originX = bar + margin
  const originY = margin + 4
  const ranks = placement.split('/').map((rank) => {
    const row: Array<string | null> = []
    for (const symbol of rank) {
      if (symbol >= '1' && symbol <= '8') {
        for (let i = 0; i < Number(symbol); i++) row.push(null)
      } else {
        row.push(symbol)
      }
    }
    return row
  })
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const color = (rank + file) % 2 === 0 ? light : dark
      const x = originX + file * square
      const y = originY + rank * square
      for (let yy = 0; yy < square; yy++) {
        for (let xx = 0; xx < square; xx++) set(x + xx, y + yy, color, 2)
      }
      const piece = blackAtBottom ? ranks[7 - rank][7 - file] : ranks[rank][file]
      if (!piece) continue
      const mask = SHAPES[piece.toLowerCase()]
      const fill = piece === piece.toUpperCase() ? { r: 252, g: 252, b: 252 } : { r: 12, g: 12, b: 12 }
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
          if (mask[row][col] !== '#') continue
          for (let dy = 0; dy < 2; dy++) {
            for (let dx = 0; dx < 2; dx++) set(x + 8 + col * 2 + dx, y + 8 + row * 2 + dy, fill, 3)
          }
        }
      }
    }
  }
  return { width, height, data }
}

export const flat = (color: Rgb, width: number, height: number): Raster => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = color.r
    data[i + 1] = color.g
    data[i + 2] = color.b
    data[i + 3] = 255
  }
  return { width, height, data }
}
