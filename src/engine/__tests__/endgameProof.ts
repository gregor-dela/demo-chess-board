import type { Board, PieceColor } from '../../types/chess'

// A test-only, colour-independent retrograde proof. A state is (attacking king,
// major, lone king) in base 64. No engine move generation or scores are used.
const squares = Array.from({ length: 64 }, (_, i) => i)
const distance = (a: number, b: number) =>
  Math.max(Math.abs(Math.floor(a / 8) - Math.floor(b / 8)), Math.abs(a % 8 - b % 8))
const steps = squares.map(a => squares.filter(b => distance(a, b) === 1))
const index = (king: number, major: number, lone: number) => (king * 64 + major) * 64 + lone

export function proveWins(piece: 'queen' | 'rook') {
  const checked = new Uint8Array(64 ** 3)
  const replies = new Uint8Array(64 ** 3)
  const mateIn = new Uint8Array(64 ** 3)
  const rays: number[][] = []
  let forced: number[] = []

  for (const king of squares) for (const major of squares) {
    if (king === major) continue
    const base = index(king, major, 0)
    const targets = []
    for (const first of steps[major]) {
      const delta = first - major
      if (piece === 'rook' && Math.abs(delta) !== 1 && Math.abs(delta) !== 8) continue
      for (let to = first; to >= 0 && to < 64 && to !== king && distance(to, to - delta) === 1; to += delta) {
        checked[base + to] = 1
        targets.push(to)
      }
    }
    rays[king * 64 + major] = targets
    for (const lone of squares) {
      if (lone === major || distance(king, lone) <= 1) continue
      const id = base + lone
      // An unguarded major can be captured. That reply can never become a win.
      for (const to of steps[lone]) {
        if (distance(king, to) > 1 && !checked[base + to]) replies[id]++
      }
      if (!replies[id] && checked[id]) forced.push(id)
    }
  }

  for (let moves = 1; forced.length > 0; moves++) {
    const next: number[] = []
    for (const id of forced) {
      const king = Math.floor(id / 4096)
      const major = Math.floor(id / 64) % 64
      const lone = id % 64
      // One winning continuation suffices for the attacker. The defender
      // cannot already be in check before that move, or block the reverse ray.
      const mark = (k: number, m: number) => {
        const previous = index(k, m, lone)
        if (checked[previous] || mateIn[previous]) return
        mateIn[previous] = moves
        // Every legal reply must now lead to a proved win for the attacker.
        for (const from of steps[lone]) {
          const parent = index(k, m, from)
          if (replies[parent] > 0 && --replies[parent] === 0) next.push(parent)
        }
      }
      for (const from of steps[king]) {
        if (from !== major && distance(from, lone) > 1) mark(from, major)
      }
      for (const from of rays[king * 64 + major]) {
        if (from !== lone) mark(king, from)
      }
    }
    forced = next
  }

  return (board: Board, attacker: PieceColor) => {
    const cells = board.flat()
    const king = cells.findIndex(p => p?.color === attacker && p.type === 'king')
    const major = cells.findIndex(p => p?.color === attacker && p.type === piece)
    const lone = cells.findIndex(p => p?.color !== attacker && p?.type === 'king')
    if (king < 0 || major < 0 || lone < 0 || cells.filter(Boolean).length !== 3) return 0
    return mateIn[index(king, major, lone)]
  }
}
