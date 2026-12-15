import shippedBook from '../../public/opening-book.json'
import { EngineMove, GameState, Square } from '../types/chess'
import { applyEngineMove, createInitialBoard, createInitialCastlingRights, generatePositionKey } from '../utils/chessUtils'
import { getPieceAtSquare } from '../utils/board'
import { getValidMoves } from '../utils/moveValidation'
import { search } from './search'
import { checkLimits, isSearchInterruptedError, SearchInterruptedError, type SearchLimits } from './searchLimits'

type LineMove = EngineMove
type BookLine = { moves: LineMove[], side: 'white'|'black', style: 'aggressive'|'positional'|'balanced' }

let jsonLines: BookLine[] | null = null

export function resetOpeningBookCache(): void {
  jsonLines = null
}
const lines: BookLine[] = [
  {
    moves: [
      { from: 'e2', to: 'e4' },
      { from: 'e7', to: 'e5' },
      { from: 'g1', to: 'f3' },
      { from: 'b8', to: 'c6' },
      { from: 'f1', to: 'c4' },
      { from: 'g8', to: 'f6' },
    ],
    side: 'black',
    style: 'balanced',
  },
  {
    moves: [
      { from: 'e2', to: 'e4' },
      { from: 'c7', to: 'c5' }, // Sicilijka
      { from: 'g1', to: 'f3' },
      { from: 'd7', to: 'd6' },
      { from: 'd2', to: 'd4' },
      { from: 'c5', to: 'd4' },
      { from: 'f3', to: 'd4' },
    ],
    side: 'black',
    style: 'aggressive',
  },
  {
    moves: [
      { from: 'e2', to: 'e4' },
      { from: 'e7', to: 'e6' }, // Francoska
      { from: 'd2', to: 'd4' },
      { from: 'd7', to: 'd5' },
      { from: 'b1', to: 'c3' },
    ],
    side: 'black',
    style: 'positional',
  },
  {
    moves: [
      { from: 'e2', to: 'e4' },
      { from: 'c7', to: 'c6' }, // Karo-Kann
      { from: 'd2', to: 'd4' },
      { from: 'd7', to: 'd5' },
      { from: 'b1', to: 'c3' },
    ],
    side: 'black',
    style: 'positional',
  },
  {
    moves: [
      { from: 'd2', to: 'd4' },
      { from: 'd7', to: 'd5' },
      { from: 'c2', to: 'c4' },
      { from: 'e7', to: 'e6' },
      { from: 'g1', to: 'f3' },
    ],
    side: 'black',
    style: 'positional',
  },
  {
    moves: [
      { from: 'c2', to: 'c4' },
      { from: 'e7', to: 'e5' },
      { from: 'g2', to: 'g3' },
      { from: 'f8', to: 'c5' },
    ],
    side: 'black',
    style: 'aggressive',
  },
  {
    moves: [
      { from: 'd2', to: 'd4' },
      { from: 'g8', to: 'f6' }, // Indijska obramba
      { from: 'c2', to: 'c4' },
      { from: 'g7', to: 'g6' },
      { from: 'b1', to: 'c3' },
      { from: 'f8', to: 'g7' },
    ],
    side: 'black',
    style: 'aggressive',
  },
]

type RawBookLine = { moves: string[]; side: 'white'|'black'; style?: string }

function parseJsonLines(data: { lines?: RawBookLine[] }): BookLine[] {
  return (data.lines || []).map((l) => ({
    moves: l.moves.map((m: string) => ({ from: m.slice(0, 2) as Square, to: m.slice(2, 4) as Square })),
    side: l.side,
    style: (l.style === 'aggressive' || l.style === 'positional' || l.style === 'balanced') ? l.style : 'balanced',
  }))
}

async function ensureJsonLoaded(limits?: SearchLimits): Promise<void> {
  if (jsonLines !== null) return
  checkLimits(limits)

  const fetchController = new AbortController()
  let timer: ReturnType<typeof setTimeout> | null = null
  let interruptReject: ((err: SearchInterruptedError) => void) | null = null

  const onAbort = () => {
    fetchController.abort()
    interruptReject?.(new SearchInterruptedError('abort'))
  }

  const limitPromise = limits
    ? new Promise<never>((_, reject) => {
        interruptReject = reject
        if (limits.signal?.aborted) {
          onAbort()
          return
        }
        limits.signal?.addEventListener('abort', onAbort, { once: true })
        const remainingMs = Math.max(0, limits.deadline - limits.now())
        timer = setTimeout(() => {
          fetchController.abort()
          reject(new SearchInterruptedError('timeout'))
        }, remainingMs)
      })
    : null

  const loadPromise = (async () => {
    const res = await fetch('/opening-book.json', { signal: fetchController.signal })
    const data: { lines?: RawBookLine[] } = await res.json()
    return parseJsonLines(data)
  })()

  try {
    const parsed = limitPromise
      ? await Promise.race([loadPromise, limitPromise])
      : await loadPromise
    jsonLines = parsed
  } catch (err) {
    if (isSearchInterruptedError(err)) {
      // Ne shranimo prekinjenega ali pretečenega nalaganja kot trajen zgrešek.
      throw err
    }
    if (limits?.signal?.aborted) {
      throw new SearchInterruptedError('abort')
    }
    jsonLines = []
  } finally {
    if (timer !== null) clearTimeout(timer)
    limits?.signal?.removeEventListener('abort', onAbort)
  }
}

// A custom game can share the same first moves as a standard opening.
// Replay only a matched book prefix, never an arbitrary long game.
function matchesBookPosition(state: GameState, played: LineMove[], limits?: SearchLimits): boolean {
  let board = createInitialBoard()
  let rights = createInitialCastlingRights()
  let enPassant: Square | null = null
  for (const move of played) {
    checkLimits(limits)
    const result = applyEngineMove(board, move.from, move.to, rights, enPassant, { applyPromotion: true })
    if (!result) return false
    board = result.board
    rights = result.nextRights
    enPassant = result.nextEnPassant
  }
  return generatePositionKey(board, state.currentPlayer, rights, enPassant) ===
    generatePositionKey(state.board, state.currentPlayer, state.castlingRights, state.enPassantTarget)
}

const shippedLines = parseJsonLines(shippedBook as { lines?: RawBookLine[] })

function activeBookLines(): BookLine[] {
  if (jsonLines && jsonLines.length > 0) return jsonLines
  return shippedLines.length > 0 ? shippedLines : lines
}

/** Ali odigrana poteza nadaljuje knjižno linijo na tej poziciji, ne glede na barvo AI. */
export function isOpeningBookMove(state: GameState, move: EngineMove): boolean {
  const played: LineMove[] = state.moveHistory.map(m => ({ from: m.from, to: m.to }))
  const continues = activeBookLines().some(line => {
    if (played.length >= line.moves.length) return false
    for (let i = 0; i < played.length; i++) {
      if (played[i].from !== line.moves[i].from || played[i].to !== line.moves[i].to) return false
    }
    const next = line.moves[played.length]
    return next.from === move.from && next.to === move.to && (next.promotion ?? null) === (move.promotion ?? null)
  })
  if (!continues) return false
  return matchesBookPosition(state, played)
}

export async function getBookMove(state: GameState, limits?: SearchLimits): Promise<EngineMove | null> {
  checkLimits(limits)
  await ensureJsonLoaded(limits)
  checkLimits(limits)

  const played: LineMove[] = state.moveHistory.map(m => ({ from: m.from, to: m.to }))
  const source: BookLine[] = activeBookLines()
  const candidates: Array<{ next: LineMove, weight: number }> = []
  for (const line of source) {
    let ok = true
    for (let i = 0; i < played.length && i < line.moves.length; i++) {
      const a = played[i]
      const b = line.moves[i]
      if (a.from !== b.from || a.to !== b.to) { ok = false; break }
    }
    if (!ok) continue
    if (played.length < line.moves.length) {
      const next = line.moves[played.length]
      const aiColor = state.aiSettings?.aiPlays ?? 'black'
      const aiStyle = state.aiSettings?.style ?? 'balanced'
      const moveIndexColor = played.length % 2 === 0 ? 'white' : 'black'
      if (moveIndexColor !== aiColor || moveIndexColor !== state.currentPlayer) continue
      const weight = line.style === aiStyle ? 3 : line.style === 'balanced' ? 2 : 1
      candidates.push({ next, weight })
    }
  }
  if (candidates.length === 0 || !matchesBookPosition(state, played, limits)) return null
  candidates.sort((a, b) => b.weight - a.weight)
  for (const c of candidates) {
    checkLimits(limits)
    const piece = getPieceAtSquare(state.board, c.next.from)
    if (!piece || piece.color !== state.currentPlayer) continue
    const legalTargets = getValidMoves(
      state.board,
      c.next.from,
      state.currentPlayer,
      state.castlingRights,
      state.enPassantTarget ?? null
    )
    if (!legalTargets.includes(c.next.to)) continue

    const applied = applyEngineMove(state.board, c.next.from, c.next.to, state.castlingRights, state.enPassantTarget ?? null, {
      applyPromotion: true,
      promotionPiece: c.next.promotion ?? 'queen',
    })
    if (!applied) continue
    const nextTurn = state.currentPlayer === 'white' ? 'black' : 'white'
    const nextClock = (applied.captured || applied.moved.type === 'pawn') ? 0 : (state.halfMoveClock ?? 0) + 1
    try {
      const res = search(
        applied.board,
        nextTurn,
        applied.nextRights,
        applied.nextEnPassant,
        2,
        -Infinity,
        Infinity,
        undefined,
        1,
        nextClock,
        undefined,
        limits
      )
      const scoreForAi = -res.score
      if (scoreForAi > -150) return c.next
    } catch (err) {
      if (isSearchInterruptedError(err)) {
        if (err.reason === 'abort') throw err
        return null
      }
      throw err
    }
  }
  return null
}
