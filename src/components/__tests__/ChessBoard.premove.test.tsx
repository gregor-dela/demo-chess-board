import React, { useReducer } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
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

const Harness: React.FC<{ initialState: GameState }> = ({ initialState }) => {
  const [state, dispatch] = useReducer(gameReducer, initialState)
  return (
    <ChessBoard
      gameState={state}
      onSquareClick={(square: Square) => dispatch({ type: 'SELECT_SQUARE', square })}
      onPieceDrop={(from: Square, to: Square) => dispatch({ type: 'MAKE_MOVE', from, to })}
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
})
