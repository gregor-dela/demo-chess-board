import { fireEvent, render, screen, within } from '@testing-library/react'
import { CapturedPiecesBar } from '../CapturedPieces'
import { summarizeCaptures } from '../../utils/capturedPieces'
import ChessBoard from '../ChessBoard'
import ChessGame from '../ChessGame'
import { baseGameState } from '../../test/chessTestUtils'
import { ChessPiece, Move, CastlingRights } from '../../types/chess'

const baseCastling: CastlingRights = {
  white: { kingSide: true, queenSide: true },
  black: { kingSide: true, queenSide: true }
}

function piece(type: ChessPiece['type'], color: ChessPiece['color']): ChessPiece {
  return { type, color, hasMoved: true }
}

function buildMove(overrides: Partial<Move> = {}): Move {
  return {
    from: 'e2',
    to: 'e4',
    piece: piece('pawn', 'white'),
    notation: 'e4',
    timestamp: new Date('2026-08-02T12:00:00Z'),
    prevHasMoved: false,
    prevCastlingRights: baseCastling,
    ...overrides,
  }
}

const renderBoardWithHistory = (
  moveHistory: Move[],
  orientation: 'whiteBottom' | 'blackBottom' = 'whiteBottom'
) =>
  render(
    <ChessBoard
      gameState={baseGameState({ moveHistory, orientation })}
      onSquareClick={() => {}}
      onPieceDrop={() => {}}
      onDeselect={() => {}}
    />
  )

describe('CapturedPiecesBar (empty state and capturer labels)', () => {
  it('renders empty state, role=list, no listitems, and no advantage badge', () => {
    const { container } = render(
      <CapturedPiecesBar capturer="white" pieces={[]} advantage={0} />
    )

    const list = container.querySelector('.captured-bar')
    expect(list).toHaveAttribute('role', 'list')
    expect(list).toHaveAttribute('aria-label', 'Pieces captured by white')
    expect(container.querySelector('.captured-bar__empty')).toBeInTheDocument()
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
    expect(container.querySelector('.captured-bar__advantage')).not.toBeInTheDocument()
  })

  it('announces the capturer on both board bars in whiteBottom and blackBottom orientations', () => {
    const { container, rerender } = renderBoardWithHistory([], 'whiteBottom')
    const barsWhiteBottom = container.querySelectorAll('.captured-bar')
    expect(barsWhiteBottom).toHaveLength(2)
    // Beli igra z dna, zato so njegove ujete figure v spodnji vrstici (kot na chess.com).
    expect(barsWhiteBottom[0]).toHaveAttribute('aria-label', 'Pieces captured by black')
    expect(barsWhiteBottom[1]).toHaveAttribute('aria-label', 'Pieces captured by white')

    rerender(
      <ChessBoard
        gameState={baseGameState({ moveHistory: [], orientation: 'blackBottom' })}
        onSquareClick={() => {}}
        onPieceDrop={() => {}}
        onDeselect={() => {}}
      />
    )
    const barsBlackBottom = container.querySelectorAll('.captured-bar')
    // Črni igra z dna, zato njegove ujete figure padejo v spodnjo vrstico.
    expect(barsBlackBottom[0]).toHaveAttribute('aria-label', 'Pieces captured by white')
    expect(barsBlackBottom[1]).toHaveAttribute('aria-label', 'Pieces captured by black')
  })
})

describe('CapturedPieces (sorting + grouping, whiteBottom)', () => {
  it('Bottom bar (whiteBottom, player side) shows pieces captured by white sorted pawn, pawn, queen', () => {
    const history: Move[] = [
      buildMove({ piece: piece('queen', 'white'), captured: piece('queen', 'black') }),
      buildMove({ piece: piece('pawn', 'white'), captured: piece('pawn', 'black') }),
      buildMove({ piece: piece('bishop', 'white'), captured: piece('pawn', 'black') }),
    ]

    const { container } = renderBoardWithHistory(history, 'whiteBottom')
    // Beli igra z dna in ujete figure se prikažejo ob njegovi strani (spodnja vrstica).
    const bottomBar = container.querySelectorAll('.captured-bar')[1] as HTMLElement
    expect(bottomBar).toHaveAttribute('aria-label', 'Pieces captured by white')
    const items = within(bottomBar).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveClass('captured-bar__piece--black')
    expect(items[0]).toHaveAttribute('aria-label', 'black pawn')
    expect(items[1]).toHaveAttribute('aria-label', 'black pawn')
    expect(items[2]).toHaveAttribute('aria-label', 'black queen')
  })

  it('Top bar (whiteBottom, opponent side) shows pieces captured by black sorted knight, rook', () => {
    const history: Move[] = [
      buildMove({ piece: piece('rook', 'black'), captured: piece('rook', 'white') }),
      buildMove({ piece: piece('knight', 'black'), captured: piece('knight', 'white') }),
    ]

    const { container } = renderBoardWithHistory(history, 'whiteBottom')
    const topBar = container.querySelectorAll('.captured-bar')[0] as HTMLElement
    expect(topBar).toHaveAttribute('aria-label', 'Pieces captured by black')
    const items = within(topBar).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveClass('captured-bar__piece--white')
    expect(items[0]).toHaveAttribute('aria-label', 'white knight')
    expect(items[1]).toHaveAttribute('aria-label', 'white rook')
  })
})

describe('CapturedPieces (advantage badge + orientation swap)', () => {
  it('shows no advantage badge when captured values are equal (queen each = 9 vs 9)', () => {
    const history: Move[] = [
      buildMove({ piece: piece('queen', 'white'), captured: piece('queen', 'black') }),
      buildMove({ piece: piece('queen', 'black'), captured: piece('queen', 'white') }),
    ]

    const { container } = renderBoardWithHistory(history, 'whiteBottom')
    expect(container.querySelector('.captured-bar__advantage')).not.toBeInTheDocument()
    expect(summarizeCaptures(history).materialDiff).toBe(0)
  })

  it('shows +12 badge on white capturer bar (Bottom in whiteBottom) when white leads by queen + knight', () => {
    const history: Move[] = [
      buildMove({ piece: piece('pawn', 'white'), captured: piece('queen', 'black') }),
      buildMove({ piece: piece('bishop', 'white'), captured: piece('knight', 'black') }),
    ]

    const { container } = renderBoardWithHistory(history, 'whiteBottom')
    const whiteBar = screen.getByRole('list', { name: 'Pieces captured by white' })
    expect(container.querySelectorAll('.captured-bar')[1]).toBe(whiteBar)
    const adv = whiteBar.querySelector('.captured-bar__advantage')
    expect(adv).toBeInTheDocument()
    expect(adv).toHaveTextContent('+12')
  })

  it('shows +2 badge on black capturer bar (Top in whiteBottom) when black leads rook vs knight', () => {
    // capturedByWhite = [knight=3], capturedByBlack = [rook=5], materialDiff = -2
    const history: Move[] = [
      buildMove({ piece: piece('knight', 'white'), captured: piece('knight', 'black') }),
      buildMove({ piece: piece('rook', 'black'), captured: piece('rook', 'white') }),
    ]

    const { container } = renderBoardWithHistory(history, 'whiteBottom')
    const blackBar = screen.getByRole('list', { name: 'Pieces captured by black' })
    expect(container.querySelectorAll('.captured-bar')[0]).toBe(blackBar)
    const adv = blackBar.querySelector('.captured-bar__advantage')
    expect(adv).toBeInTheDocument()
    expect(adv).toHaveTextContent('+2')
  })

  it('places the player bars next to their own side in blackBottom while preserving capturer labels and advantage', () => {
    const history: Move[] = [
      buildMove({ piece: piece('pawn', 'white'), captured: piece('rook', 'black') }),
    ]
    const { container } = renderBoardWithHistory(history, 'blackBottom')
    const bars = container.querySelectorAll('.captured-bar')

    // Top in blackBottom = white's captures ([black rook], +5) — beli igra z vrha
    expect(bars[0]).toHaveAttribute('aria-label', 'Pieces captured by white')
    const items = within(bars[0] as HTMLElement).getAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(items[0]).toHaveAttribute('aria-label', 'black rook')
    expect(items[0]).toHaveClass('captured-bar__piece--black')
    expect(bars[0].querySelector('.captured-bar__advantage')).toHaveTextContent('+5')

    // Bottom in blackBottom = black's captures (empty) — črni igra z dna
    expect(bars[1]).toHaveAttribute('aria-label', 'Pieces captured by black')
    expect(bars[1].querySelector('.captured-bar__empty')).toBeInTheDocument()
  })
})

describe('CapturedPieces (capturer accessibility in full game)', () => {
  it('White takes a black pawn and Black takes a white pawn across flip, undo and redo', () => {
    const { container } = render(<ChessGame />)

    const clickSquare = (square: string) => {
      const el = container.querySelector(`[data-square="${square}"]`) as HTMLElement
      fireEvent.click(el)
    }

    // 1. e4 d5 2. exd5 (White captures black pawn)
    clickSquare('e2')
    clickSquare('e4')
    clickSquare('d7')
    clickSquare('d5')
    clickSquare('e4')
    clickSquare('d5')

    const whiteListBeforeFlip = screen.getByRole('list', { name: 'Pieces captured by white' })
    expect(within(whiteListBeforeFlip).getByLabelText('black pawn')).toBeInTheDocument()
    // V whiteBottom beli igra z dna, zato so njegove ujete figure v spodnji vrstici.
    const barsBeforeFlip = container.querySelectorAll('.captured-bar')
    expect(barsBeforeFlip[1]).toBe(whiteListBeforeFlip)

    // Flip orientation to blackBottom: label still says "Pieces captured by white", visual row swaps to top
    fireEvent.click(screen.getByRole('button', { name: /Flip board/i }))
    const whiteListAfterFlip = screen.getByRole('list', { name: 'Pieces captured by white' })
    expect(within(whiteListAfterFlip).getByLabelText('black pawn')).toBeInTheDocument()
    const barsAfterFlip = container.querySelectorAll('.captured-bar')
    expect(barsAfterFlip[0]).toBe(whiteListAfterFlip)

    // Flip back to whiteBottom
    fireEvent.click(screen.getByRole('button', { name: /Flip board/i }))

    // Undo exd5 -> black pawn disappears from white's captures
    fireEvent.click(screen.getByRole('button', { name: /Undo Move/i }))
    expect(
      within(screen.getByRole('list', { name: 'Pieces captured by white' })).queryByLabelText('black pawn')
    ).not.toBeInTheDocument()

    // Redo exd5 -> black pawn returns under white's captures
    fireEvent.click(screen.getByRole('button', { name: /Redo Move/i }))
    expect(
      within(screen.getByRole('list', { name: 'Pieces captured by white' })).getByLabelText('black pawn')
    ).toBeInTheDocument()

    // 2... Qxd5 (Black captures white pawn)
    clickSquare('d8')
    clickSquare('d5')
    const blackList = screen.getByRole('list', { name: 'Pieces captured by black' })
    expect(within(blackList).getByLabelText('white pawn')).toBeInTheDocument()
    expect(container.querySelectorAll('.captured-bar')[0]).toBe(blackList)

    // Flip again: Black's captures move to bottom bar while keeping "Pieces captured by black"
    fireEvent.click(screen.getByRole('button', { name: /Flip board/i }))
    const blackListFlipped = screen.getByRole('list', { name: 'Pieces captured by black' })
    expect(within(blackListFlipped).getByLabelText('white pawn')).toBeInTheDocument()
    expect(container.querySelectorAll('.captured-bar')[1]).toBe(blackListFlipped)
  })
})
