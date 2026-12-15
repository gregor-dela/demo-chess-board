import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as aiClient from '../../engine/aiClient'
import { resetOpeningBookCache } from '../../engine/openingBook'
import * as searchLimits from '../../engine/searchLimits'
import { baseGameState, parseFen } from '../../test/chessTestUtils'
import type { AiProgress, EngineMove, Square } from '../../types/chess'
import ChessGame from '../ChessGame'

const square = (name: Square) => screen.getByLabelText(new RegExp(`^${name} `))

function play(from: Square, to: Square) {
  fireEvent.click(square(from))
  fireEvent.click(square(to))
}

function expectSquares(...labels: string[]) {
  for (const label of labels) expect(screen.getByLabelText(label)).toBeInTheDocument()
}

function expectHistory(...moves: string[]) {
  const history = within(screen.getByRole('region', { name: 'Move history' }))
  const rows = history.queryAllByRole('button')
  expect(rows).toHaveLength(moves.length)
  moves.forEach((move, index) => expect(within(rows[index]).getByText(move)).toBeVisible())
}

function renderPosition(fen: string) {
  const { board, turn, rights, enPassant } = parseFen(fen)
  const initialState = baseGameState({
    board, currentPlayer: turn, castlingRights: rights, enPassantTarget: enPassant, positionCounts: {},
  })
  render(<ChessGame initialState={initialState} />)
}

describe('Local gameplay', () => {
  it("finishes Scholar's mate using keyboard, touch and drag-and-drop", async () => {
    const user = userEvent.setup()
    render(<ChessGame />)
    act(() => square('e2').focus())
    await user.keyboard('{Enter}{ArrowUp}{ArrowUp} ')
    expectSquares('e4 white pawn', 'e2 empty')

    for (const tap of [square('e7'), square('e5')]) {
      fireEvent.touchStart(tap)
      fireEvent.touchEnd(tap)
      fireEvent.click(tap)
    }
    expectSquares('e5 black pawn', 'e7 empty')

    play('d1', 'h5')
    play('b8', 'c6')
    play('f1', 'c4')
    play('g8', 'f6')

    const queen = square('h5').querySelector('[draggable="true"]')!
    const data = new Map<string, string>()
    const dataTransfer = { setData: data.set.bind(data), getData: data.get.bind(data) }
    await user.pointer({ target: queen, keys: '[MouseLeft>]' })
    fireEvent.dragStart(queen, { dataTransfer })
    fireEvent.dragOver(square('f7'), { dataTransfer })
    fireEvent.drop(square('f7'), { dataTransfer })
    fireEvent.dragEnd(queen)
    expectSquares('h5 empty', 'f7 white queen')
    expectHistory('e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#')
    expect(screen.getByRole('status')).toHaveTextContent('Checkmate — White wins!')
  })

  it.each([
    ['g1', 'h1', 'f1', 'O-O+', 'King in check'],
    ['c1', 'a1', 'd1', 'O-O-O', 'Game in progress'],
  ] as const)('castles to %s and updates check status', (to, rook, dest, san, status) => {
    renderPosition('5k2/8/8/8/8/8/8/R3K2R w KQ - 0 1')
    play('e1', to)
    expectSquares('e1 empty', `${rook} empty`, `${to} white king`, `${dest} white rook`)
    expectHistory(san)
    expect(screen.getByRole('status')).toHaveTextContent('Black to move')
    expect(screen.getByRole('status')).toHaveTextContent(status)
  })

  it('undoes and redoes en passant with discovered check', () => {
    renderPosition('3k4/4p3/8/3P4/8/8/8/K2R4 b - - 0 1')
    play('e7', 'e5')
    play('d5', 'e6')
    const expectCapture = () => {
      expectSquares('d5 empty', 'e5 empty', 'e6 white pawn')
      expectHistory('e5', 'dxe6 e.p.+')
      expect(screen.getByRole('status')).toHaveTextContent('Black to move')
      expect(screen.getByRole('status')).toHaveTextContent('King in check')
    }
    expectCapture()
    fireEvent.click(screen.getByText('Undo move'))
    expectSquares('d5 white pawn', 'e5 black pawn', 'e6 empty')
    expectHistory('e5')
    expect(screen.getByRole('status')).toHaveTextContent('White to move')
    expect(screen.getByRole('status')).toHaveTextContent('Game in progress')
    fireEvent.click(screen.getByText('Redo move'))
    expectCapture()
  })

  it('records a checking underpromotion only after choosing the knight', () => {
    renderPosition('8/2k1P3/8/8/8/8/7p/K7 w - - 0 1')
    play('e7', 'e8')
    const dialog = within(screen.getByRole('dialog', { name: 'Promote Pawn' }))
    expectHistory()
    expectSquares('e7 white pawn', 'e8 empty')
    expect(screen.getByText('White to move')).toBeVisible()
    fireEvent.click(dialog.getByRole('button', { name: 'White Knight' }))
    expectSquares('e7 empty', 'e8 white knight')
    expectHistory('e8=N+')
    expect(screen.getByRole('status')).toHaveTextContent('Black to move')
    expect(screen.getByRole('status')).toHaveTextContent('King in check')
  })
})

describe('Player vs AI gameplay', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetOpeningBookCache()
    aiClient.resetAIClient()
  })

  it.each([
    {
      human: 'White', side: 'black', moves: ['f2f3', 'e7e5'],
      opening: ['f3', 'e5'], blunder: ['g2', 'g4'], ending: ['g4', 'Qh4#'],
      before: ['g2 white pawn', 'g4 empty', 'd8 black queen', 'h4 empty'],
      after: ['g2 empty', 'g4 white pawn', 'd8 empty', 'h4 black queen'],
      winner: 'Black',
    },
    {
      human: 'Black', side: 'white', moves: ['e2e4', 'f7f6', 'd2d4'],
      opening: ['e4', 'f6', 'd4'], blunder: ['g7', 'g5'], ending: ['g5', 'Qh5#'],
      before: ['g7 black pawn', 'g5 empty', 'd1 white queen', 'h5 empty'],
      after: ['g7 empty', 'g5 black pawn', 'd1 empty', 'h5 white queen'],
      winner: 'White',
    },
  ] as const)('plays as $human through mate and restores the last pair of moves', async game => {
    // Supply only the opening. The real engine must find the mating reply outside the book.
    const { moves, side } = game
    vi.spyOn(searchLimits, 'monotonicNow').mockReturnValue(0)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      json: async () => ({ lines: [{ moves, side, style: 'balanced' }] }),
    } as Response)
    render(<ChessGame />)
    fireEvent.click(screen.getByText('Toggle game mode'))
    fireEvent.change(screen.getByLabelText('AI Difficulty'), { target: { value: '2' } })
    if (game.human === 'White') {
      play('f2', 'f3')
      await screen.findByLabelText('e5 black pawn')
    } else {
      fireEvent.change(screen.getByLabelText('AI Side'), { target: { value: side } })
      await screen.findByLabelText('e4 white pawn')
      play('f7', 'f6')
      await screen.findByLabelText('d4 white pawn')
    }

    const expectMate = () => {
      expectSquares(...game.after)
      expectHistory(...game.opening, ...game.ending)
      expect(screen.getByRole('status')).toHaveTextContent(`Checkmate — ${game.winner} wins!`)
    }
    play(game.blunder[0], game.blunder[1])
    await screen.findByText(/Checkmate —/)
    expectMate()
    fireEvent.click(screen.getByText('Undo move'))
    expectSquares(...game.before)
    expectHistory(...game.opening)
    expect(screen.getByRole('status')).toHaveTextContent(`${game.human} to move`)
    fireEvent.click(screen.getByText('Redo move'))
    expectMate()
  })

  it('discards a late reply even when the new game reaches the same position', async () => {
    vi.useFakeTimers()
    const progress = (bestMove: EngineMove): AiProgress => ({
      bestMove, pv: [bestMove], source: 'search', depth: 1, maxDepth: 3,
      scoreCp: 0, elapsedMs: 1, timeBudgetMs: 1200,
    })
    // Deliberately ignore cancellation, as if a result were already in transit.
    vi.spyOn(aiClient, 'computeBestMoveProgressAsync')
      .mockImplementationOnce(async function* () {
        yield progress({ from: 'e7', to: 'e5' })
        await new Promise(resolve => setTimeout(resolve, 300))
        yield progress({ from: 'e7', to: 'e5' })
      })
      .mockImplementationOnce(async function* () {
        await new Promise(resolve => setTimeout(resolve, 600))
        yield progress({ from: 'c7', to: 'c5' })
      })
    const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
    render(<ChessGame />)
    fireEvent.click(screen.getByText('Toggle game mode'))
    play('e2', 'e4')
    await advance(1)
    expect(screen.getByTestId('ai-progress')).toHaveTextContent('e5')
    fireEvent.click(screen.getByText('Reset game'))
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: 'Reset Game' }))
    expectHistory()
    expectSquares('e2 white pawn', 'e4 empty')
    expect(screen.getByRole('status')).toHaveTextContent('White to move')
    expect(screen.queryByText('AI is thinking')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('Toggle game mode'))
    play('e2', 'e4')
    await advance(350)
    expectHistory('e4')
    expectSquares('e7 black pawn', 'e5 empty')
    expect(screen.getByText('AI is thinking')).toBeVisible()
    expect(screen.queryByTestId('ai-progress')).not.toBeInTheDocument()
    await advance(300)
    expectHistory('e4', 'c5')
    expectSquares('e7 black pawn', 'e5 empty', 'c7 empty', 'c5 black pawn')
    expect(screen.getByRole('status')).toHaveTextContent('White to move')
    expect(screen.queryByText('AI is thinking')).not.toBeInTheDocument()
  })
})
