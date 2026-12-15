import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import GameControls from '../GameControls'
import type { GameControlsProps } from '../../types/chess'
import { baseGameState } from '../../test/chessTestUtils'
import { startClock } from '../../utils/clock'

const props = (gameState: GameControlsProps['gameState'], onSetClock = vi.fn()): GameControlsProps => ({
  gameState,
  onResetGame: () => {},
  onUndoMove: () => {},
  onRedoMove: () => {},
  onToggleOrientation: () => {},
  onToggleMode: () => {},
  onSetAiSettings: () => {},
  onPreviewMove: () => {},
  onSetBoardTheme: () => {},
  onSetClock,
  onRetryAI: () => {},
})

describe('GameControls clock', () => {
  it('offers an untimed game and can select bullet 1+0', async () => {
    const onSetClock = vi.fn()
    render(<GameControls {...props(baseGameState(), onSetClock)} />)
    expect(screen.getByTestId('white-clock')).toHaveTextContent('White —')
    await userEvent.selectOptions(screen.getByLabelText('Time control'), '60000:0')
    expect(onSetClock).toHaveBeenCalledWith(60_000, 0)
  })

  it('shows a minute for each side when 1+0 is running', () => {
    const clock = startClock(60_000, 0, Date.now())
    render(<GameControls {...props(baseGameState({ clock, currentPlayer: 'white' }))} />)
    expect(screen.getByTestId('white-clock')).toHaveTextContent('1:00')
    expect(screen.getByTestId('black-clock')).toHaveTextContent('1:00')
  })

  it('announces a loss on time', () => {
    render(<GameControls {...props(baseGameState({
      gameStatus: 'timeout',
      flaggedPlayer: 'white',
      clock: { initialMs: 60_000, whiteMs: 0, blackMs: 60_000, incrementMs: 0, deadline: null },
    }))} />)
    expect(screen.getByRole('status')).toHaveTextContent('White lost on time')
  })
})
