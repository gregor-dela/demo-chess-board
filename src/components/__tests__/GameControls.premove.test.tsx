import { render, screen, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import GameControls from '../GameControls'
import type { GameControlsProps, PremoveNotice, Square } from '../../types/chess'
import { baseGameState } from '../../test/chessTestUtils'

const renderControls = (overrides: Partial<GameControlsProps['gameState']> = {}, onCancelPremove = vi.fn()) => {
  const props: GameControlsProps = {
    gameState: baseGameState(overrides),
    onResetGame: vi.fn(),
    onUndoMove: vi.fn(),
    onRedoMove: vi.fn(),
    onToggleOrientation: vi.fn(),
    onToggleMode: vi.fn(),
    onSetAiSettings: vi.fn(),
    onPreviewMove: vi.fn(),
    onSetBoardTheme: vi.fn(),
    onSetPieceSet: () => {},
    onRetryAI: vi.fn(),
    onCancelPremove,
  }
  return { ...render(<GameControls {...props} />), onCancelPremove }
}

describe('GameControls - premove', () => {
  it('prikaže nastavljen premove in gumb za preklic', () => {
    renderControls({
      premove: { from: 'e2' as Square, to: 'e4' as Square, pieceType: 'pawn', color: 'white' },
      premoveNotice: 'set',
    })

    expect(screen.getByText('e2 → e4')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Cancel premove/i })).toBeInTheDocument()
    expect(screen.getByTestId('premove-announcement')).toHaveTextContent('Premove set')
  })

  it('ob kliku na Prekliči pokliče onCancelPremove', () => {
    const { onCancelPremove } = renderControls({
      premove: { from: 'e2' as Square, to: 'e4' as Square, pieceType: 'pawn', color: 'white' },
      premoveNotice: 'set',
    })

    fireEvent.click(screen.getByRole('button', { name: /Cancel premove/i }))
    expect(onCancelPremove).toHaveBeenCalledTimes(1)
  })

  it('najavi zavržen premove brez gumba za preklic', () => {
    renderControls({ premove: null, premoveNotice: 'discarded' })
    expect(screen.getByTestId('premove-notice')).toHaveTextContent(/^Premove discarded$/)
    expect(screen.getByTestId('premove-announcement')).toHaveTextContent('Premove discarded')
    expect(screen.queryByRole('button', { name: /Cancel premove/i })).toBeNull()
  })

  it('pravilno najavi vse dogodke premove', () => {
    const expected: Record<PremoveNotice, string> = {
      set: 'Premove set',
      cancelled: 'Premove cancelled',
      discarded: 'Premove discarded',
      played: 'Premove played',
    }
    for (const notice of Object.keys(expected) as PremoveNotice[]) {
      const { unmount } = renderControls({
        premove: { from: 'e2' as Square, to: 'e4' as Square, pieceType: 'pawn', color: 'white' },
        premoveNotice: notice,
      })
      expect(screen.getByTestId('premove-announcement')).toHaveTextContent(expected[notice])
      unmount()
    }
  })

  it('brez premove in brez dogodka sekcije ne prikaže', () => {
    renderControls({ premove: null, premoveNotice: null })
    expect(screen.queryByTestId('premove-announcement')).toBeNull()
  })
})
