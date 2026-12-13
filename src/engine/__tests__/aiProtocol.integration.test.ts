import { describe, test, expect, beforeEach, vi, afterEach } from 'vitest'
import { runAiRequest, type AiWorkerResponse } from '../aiProtocol'
import { resetSearchGlobals } from '../search'
import { resetTranspositionTable } from '../ai'
import * as openingBook from '../openingBook'
import { position } from '../../test/chessTestUtils'
import { getValidMoves } from '../../utils/moveValidation'
import { getPieceAtSquare } from '../../utils/board'

describe('aiProtocol integration — five-piece endgame crash regression', () => {
  beforeEach(() => {
    resetSearchGlobals()
    resetTranspositionTable()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('unmocked runAiRequest handles White Kg5 Qb5 Pd5 vs Black Kd4 Qd6 without crashing', async () => {
    vi.spyOn(openingBook, 'getBookMove').mockResolvedValue(null)

    const state = {
      ...position(
        {
          g5: { type: 'king', color: 'white', hasMoved: true },
          b5: { type: 'queen', color: 'white', hasMoved: true },
          d5: { type: 'pawn', color: 'white', hasMoved: true },
          d4: { type: 'king', color: 'black', hasMoved: true },
          d6: { type: 'queen', color: 'black', hasMoved: true },
        },
        'white'
      ),
      mode: 'pvai' as const,
      aiSettings: {
        aiPlays: 'white' as const,
        depth: 1,
        moveTimeMs: 1200,
        autoAnalyze: false,
        style: 'balanced' as const,
      },
    }

    const messages: AiWorkerResponse[] = []
    await runAiRequest(
      { id: 1, state, depth: 1, moveTimeMs: 1200 },
      (msg) => messages.push(msg)
    )

    expect(messages.map((m) => m.type)).toEqual(['progress', 'done'])
    const progressMsg = messages[0]
    expect(progressMsg.type).toBe('progress')
    if (progressMsg.type === 'progress') {
      const move = progressMsg.progress.bestMove
      expect(move).toBeTruthy()
      const piece = getPieceAtSquare(state.board, move!.from)
      expect(piece?.color).toBe('white')
      const legal = getValidMoves(state.board, move!.from, 'white', state.castlingRights, state.enPassantTarget)
      expect(legal).toContain(move!.to)
    }
  })

  test('unmocked runAiRequest handles mirrored colors (Black Kg4 Qb4 Pd4 vs White Kd5 Qd3)', async () => {
    vi.spyOn(openingBook, 'getBookMove').mockResolvedValue(null)

    const state = {
      ...position(
        {
          g4: { type: 'king', color: 'black', hasMoved: true },
          b4: { type: 'queen', color: 'black', hasMoved: true },
          d4: { type: 'pawn', color: 'black', hasMoved: true },
          d5: { type: 'king', color: 'white', hasMoved: true },
          d3: { type: 'queen', color: 'white', hasMoved: true },
        },
        'black'
      ),
      mode: 'pvai' as const,
      aiSettings: {
        aiPlays: 'black' as const,
        depth: 1,
        moveTimeMs: 1200,
        autoAnalyze: false,
        style: 'balanced' as const,
      },
    }

    const messages: AiWorkerResponse[] = []
    await runAiRequest(
      { id: 2, state, depth: 1, moveTimeMs: 1200 },
      (msg) => messages.push(msg)
    )

    expect(messages.map((m) => m.type)).toEqual(['progress', 'done'])
    const progressMsg = messages[0]
    if (progressMsg.type === 'progress') {
      const move = progressMsg.progress.bestMove
      expect(move).toBeTruthy()
      const piece = getPieceAtSquare(state.board, move!.from)
      expect(piece?.color).toBe('black')
      const legal = getValidMoves(state.board, move!.from, 'black', state.castlingRights, state.enPassantTarget)
      expect(legal).toContain(move!.to)
    }
  })
})
