import React, { useReducer } from 'react'
import { render, screen, fireEvent, act } from '@testing-library/react'
import ChessBoard from '../ChessBoard'
import { gameReducer } from '../../hooks/gameReducer'
import type { GameState, Square } from '../../types/chess'
import { baseGameState, createEmptyBoard, setPiece } from '../../test/chessTestUtils'

const pvaiState = (overrides: Partial<GameState> = {}): GameState => {
  const board = createEmptyBoard()
  setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
  setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
  setPiece(board, 'e2', { type: 'pawn', color: 'white', hasMoved: false })
  setPiece(board, 'e7', { type: 'pawn', color: 'black', hasMoved: false })
  return baseGameState({
    board,
    mode: 'pvai',
    currentPlayer: 'black',
    aiSettings: { aiPlays: 'black' },
    ...overrides,
  })
}

/**
 * jsdom ne podpira PointerEvent, zato zgradimo MouseEvent in mu ročno dodamo
 * `pointerType`, da React-ov sintetični pointer dogodek dobi pravo vrednost.
 */
const firePointerDown = (el: Element, init: { pointerType?: string; button?: number } = {}) => {
  const event = new MouseEvent('pointerdown', {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
  })
  if (init.pointerType !== undefined) {
    Object.defineProperty(event, 'pointerType', { value: init.pointerType, configurable: true })
  }
  fireEvent(el, event)
}

const Harness: React.FC<{ initialState: GameState; onState?: (state: GameState) => void }> = ({
  initialState,
  onState,
}) => {
  const [state, dispatch] = useReducer(gameReducer, initialState)
  onState?.(state)
  return (
    <ChessBoard
      gameState={state}
      onSquareClick={(square: Square) => dispatch({ type: 'SELECT_SQUARE', square, timestamp: new Date() })}
      onPieceDrop={(from: Square, to: Square) => dispatch({ type: 'MAKE_MOVE', from, to, timestamp: new Date() })}
      onDeselect={() => dispatch({ type: 'DESELECT_SQUARE' })}
    />
  )
}

describe('ChessBoard - premove', () => {
  it('označi izvor in cilj ter prikaže duh figuro', () => {
    const premove = { from: 'e2' as Square, to: 'e4' as Square, pieceType: 'pawn' as const, color: 'white' as const }
    const { container } = render(<Harness initialState={{ ...pvaiState(), premove, premoveNotice: 'set' }} />)

    expect(container.querySelector('[data-square="e2"]')).toHaveClass('chess-square-premove')
    expect(container.querySelector('[data-square="e4"]')).toHaveClass('chess-square-premove')
    expect(screen.getByTestId('premove-ghost-e4')).toBeInTheDocument()
  })

  it('brez premove ne označi polj', () => {
    const { container } = render(<Harness initialState={pvaiState()} />)
    expect(container.querySelectorAll('.chess-square-premove')).toHaveLength(0)
    expect(screen.queryByTestId('premove-ghost-e4')).toBeNull()
  })

  it('klik izvor → cilj med potezo AI nastavi premove', () => {
    const { container } = render(<Harness initialState={pvaiState()} />)

    fireEvent.click(container.querySelector('[data-square="e2"]')!)
    fireEvent.click(container.querySelector('[data-square="e4"]')!)

    expect(container.querySelector('[data-square="e2"]')).toHaveClass('chess-square-premove')
    expect(container.querySelector('[data-square="e4"]')).toHaveClass('chess-square-premove')
    expect(screen.getByTestId('premove-ghost-e4')).toBeInTheDocument()
  })

  it('regresija: mišji klik (pointerdown + click) med potezo AI ohrani izbiro in nastavi premove', () => {
    const { container } = render(<Harness initialState={pvaiState()} />)
    const e2 = container.querySelector('[data-square="e2"]') as Element
    const e4 = container.querySelector('[data-square="e4"]') as Element

    // Realen mišji klik sproži pointerdown IN click na istem polju; druga izbira
    // istega polja ne sme takoj preklicati pravkar nastavljene izbire.
    firePointerDown(e2, { pointerType: 'mouse', button: 0 })
    fireEvent.click(e2)
    expect(e2).toHaveClass('chess-square-selected')

    // Klik na cilj (pointerdown na praznem polju ne naredi nič, click izbere cilj).
    firePointerDown(e4, { pointerType: 'mouse', button: 0 })
    fireEvent.click(e4)

    expect(container.querySelector('[data-square="e2"]')).toHaveClass('chess-square-premove')
    expect(container.querySelector('[data-square="e4"]')).toHaveClass('chess-square-premove')
    expect(screen.getByTestId('premove-ghost-e4')).toBeInTheDocument()
  })

  it('regresija: dotik (touchStart + click) med potezo AI ohrani izbiro in nastavi premove', () => {
    const { container } = render(<Harness initialState={pvaiState()} />)
    const e2 = container.querySelector('[data-square="e2"]') as Element
    const e4 = container.querySelector('[data-square="e4"]') as Element

    // Dotik na mobilnih napravah sproži touchStart, touchEnd in nato še `click`.
    fireEvent.touchStart(e2)
    fireEvent.touchEnd(e2)
    fireEvent.click(e2)
    expect(e2).toHaveClass('chess-square-selected')

    fireEvent.touchStart(e4)
    fireEvent.touchEnd(e4)
    fireEvent.click(e4)

    expect(container.querySelector('[data-square="e2"]')).toHaveClass('chess-square-premove')
    expect(container.querySelector('[data-square="e4"]')).toHaveClass('chess-square-premove')
    expect(screen.getByTestId('premove-ghost-e4')).toBeInTheDocument()
  })

  it('regresija: vlečenje (pointerdown + drag) med potezo AI nastavi premove', () => {
    const { container } = render(<Harness initialState={pvaiState()} />)
    const fromSquare = container.querySelector('[data-square="e2"]') as Element
    const pieceEl = fromSquare.querySelector('.chess-piece') as Element
    const toSquare = container.querySelector('[data-square="e4"]') as Element

    const store: Record<string, string> = {}
    const dt = {
      setData: (type: string, val: string) => { store[type] = String(val) },
      getData: (type: string) => store[type] ?? '',
      clearData: () => { Object.keys(store).forEach((k) => delete store[k]) },
      dropEffect: 'move',
      effectAllowed: 'all',
      files: [],
      items: [],
      types: [],
    } as unknown as DataTransfer

    firePointerDown(fromSquare, { pointerType: 'mouse', button: 0 })
    fireEvent.dragStart(pieceEl, { dataTransfer: dt })
    fireEvent.dragOver(toSquare, { dataTransfer: dt })
    fireEvent.drop(toSquare, { dataTransfer: dt })

    expect(container.querySelector('[data-square="e2"]')).toHaveClass('chess-square-premove')
    expect(screen.getByTestId('premove-ghost-e4')).toBeInTheDocument()
  })

  it('human cannot move Black AI via mouse, keyboard, or touch while Black AI is to move', () => {
    let latestState = pvaiState()
    const { container } = render(
      <Harness initialState={pvaiState()} onState={(s) => { latestState = s }} />
    )
    const e7 = container.querySelector('[data-square="e7"]') as HTMLElement
    const e5 = container.querySelector('[data-square="e5"]') as HTMLElement

    // Mouse attempt
    firePointerDown(e7, { pointerType: 'mouse', button: 0 })
    fireEvent.click(e7)
    fireEvent.click(e5)
    expect(latestState.moveHistory).toHaveLength(0)

    // Keyboard attempt
    act(() => e7.focus())
    fireEvent.keyDown(e7, { key: 'Enter' })
    act(() => e5.focus())
    fireEvent.keyDown(e5, { key: 'Enter' })
    expect(latestState.moveHistory).toHaveLength(0)

    // Touch attempt
    fireEvent.touchStart(e7)
    fireEvent.touchEnd(e5)
    expect(latestState.moveHistory).toHaveLength(0)
  })

  it.each(['e4', 'b3'])('Escape on %s cancels the premove even away from the source', (square) => {
    let latestState = pvaiState()
    const premove = { from: 'e2' as Square, to: 'e4' as Square, pieceType: 'pawn' as const, color: 'white' as const }
    const { container } = render(
      <Harness
        initialState={{ ...pvaiState(), premove, premoveNotice: 'set' }}
        onState={(s) => { latestState = s }}
      />
    )
    expect(screen.getByTestId('premove-ghost-e4')).toBeInTheDocument()

    const focused = container.querySelector(`[data-square="${square}"]`) as HTMLElement
    act(() => focused.focus())
    fireEvent.keyDown(focused, { key: 'Escape' })

    expect(latestState.premove).toBeNull()
    expect(latestState.premoveNotice).toBe('cancelled')
    expect(screen.queryByTestId('premove-ghost-e4')).toBeNull()
  })

  it('selected human piece can still target an AI-occupied square', () => {
    const board = createEmptyBoard()
    setPiece(board, 'e1', { type: 'king', color: 'white', hasMoved: false })
    setPiece(board, 'e8', { type: 'king', color: 'black', hasMoved: false })
    setPiece(board, 'e4', { type: 'pawn', color: 'white', hasMoved: true })
    setPiece(board, 'd5', { type: 'pawn', color: 'black', hasMoved: true })
    const state = baseGameState({
      board,
      mode: 'pvai',
      currentPlayer: 'white',
      aiSettings: { aiPlays: 'black' },
    })
    let latestState = state
    const { container } = render(
      <Harness initialState={state} onState={(s) => { latestState = s }} />
    )
    const e4 = container.querySelector('[data-square="e4"]') as HTMLElement
    const d5 = container.querySelector('[data-square="d5"]') as HTMLElement

    firePointerDown(e4, { pointerType: 'mouse', button: 0 })
    fireEvent.click(e4)
    firePointerDown(d5, { pointerType: 'mouse', button: 0 })
    fireEvent.click(d5)

    expect(latestState.moveHistory.map((m) => m.notation)).toEqual(['exd5'])
  })
})
