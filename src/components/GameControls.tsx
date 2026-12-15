import React, { useMemo, useRef, useState } from 'react'
import { BoardTheme, GameControlsProps, GameState } from '../types/chess'
import ConfirmationDialog from './ConfirmationDialog'
import { formatPrincipalVariation } from '../utils/notation'
import { BOARD_THEMES, getBoardThemePalette } from '../utils/boardThemes'
import { exportPgn, importPgn } from '../utils/pgn'
import { fenFromImageFile } from '../utils/boardPhoto'

const PREMOVE_NOTICE_TEXT: Record<NonNullable<GameState['premoveNotice']>, string> = {
  set: 'Premove set',
  cancelled: 'Premove cancelled',
  discarded: 'Premove discarded',
  played: 'Premove played',
}

function getStatusCopy(gameState: GameControlsProps['gameState']) {
  const playerToMove = gameState.currentPlayer === 'white' ? 'White to move' : 'Black to move'
  const winner = gameState.currentPlayer === 'white' ? 'Black' : 'White'

  switch (gameState.gameStatus) {
    case 'check':
      return {
        title: playerToMove,
        description: 'King in check.',
        badgeLabel: '⚠️ Check!',
        badgeClassName: 'status-pill--warning',
      }
    case 'checkmate':
      return {
        title: 'Checkmate',
        description: `Checkmate — ${winner} wins!`,
        badgeLabel: 'Checkmate',
        badgeClassName: 'status-pill--critical',
      }
    case 'stalemate':
      return {
        title: 'Draw',
        description: 'Stalemate — Draw!',
        badgeLabel: 'Draw',
        badgeClassName: 'status-pill--muted',
      }
    case 'draw':
      return {
        title: 'Draw',
        description: 'Draw reached.',
        badgeLabel: 'Draw',
        badgeClassName: 'status-pill--muted',
      }
    case 'active':
    default:
      return {
        title: playerToMove,
        description: 'Game in progress.',
        badgeLabel: 'Active',
        badgeClassName: 'status-pill--active',
      }
  }
}

const GameControls: React.FC<GameControlsProps> = ({
  gameState,
  onResetGame,
  onUndoMove,
  onRedoMove,
  onToggleOrientation,
  onToggleMode,
  onSetAiSettings,
  onPreviewMove,
  onSetBoardTheme,
  onRetryAI,
  onCancelPremove,
  onLoadGame,
}) => {
  const [showResetDialog, setShowResetDialog] = useState(false)
  const [pgnText, setPgnText] = useState('')
  const [pgnError, setPgnError] = useState<string | null>(null)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [photoFen, setPhotoFen] = useState<string | null>(null)
  const [photoSide, setPhotoSide] = useState<'w' | 'b'>('w')
  const [photoBlackAtBottom, setPhotoBlackAtBottom] = useState(false)
  const photoRequest = useRef(0)
  const statusCopy = getStatusCopy(gameState)
  const currentModeLabel = gameState.mode === 'pvai' ? 'Player vs AI' : 'Player vs Player'
  const aiSettings = gameState.aiSettings

  const openReset = () => setShowResetDialog(true)
  const clearPhotoResult = () => {
    setPhotoError(null)
    setPhotoFen(null)
  }

  const handleConfirmReset = () => {
    onResetGame()
    setShowResetDialog(false)
    clearPhotoResult()
  }
  const handleCancelReset = () => setShowResetDialog(false)

  const loadPgnText = (text: string) => {
    const result = importPgn(text)
    if (!result.ok) {
      setPgnError(result.error)
      return
    }
    setPgnError(null)
    clearPhotoResult()
    onLoadGame?.(result.game)
  }

  const handleImportPgn = () => loadPgnText(pgnText)

  const handleExportPgn = () => {
    setPgnError(null)
    setPgnText(exportedPgn)
  }

  const handlePgnFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result ?? '')
      setPgnText(text)
      loadPgnText(text)
    }
    reader.onerror = () => setPgnError('The PGN file could not be read.')
    reader.readAsText(file)
  }

  const handlePhotoFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setPhotoFile(file)
    setPhotoError(null)
  }

  const handleLoadPhoto = () => {
    if (!photoFile) {
      setPhotoError('Choose a board photo first.')
      return
    }
    const options = { activeColor: photoSide, blackAtBottom: photoBlackAtBottom }
    const request = ++photoRequest.current
    void fenFromImageFile(photoFile, options).then((result) => {
      if (request !== photoRequest.current) return
      if (!result.ok) {
        setPhotoError(result.error)
        return
      }
      const loaded = importPgn(`[FEN "${result.fen}"]\n\n*`)
      if (!loaded.ok) {
        setPhotoError(loaded.error)
        return
      }
      setPhotoError(null)
      setPhotoFen(result.fen)
      onLoadGame?.(loaded.game)
    })
  }

  const difficultyLabel = (depth: number): string => {
    if (depth <= 1) return 'Easy'
    if (depth === 2) return 'Easy-Medium'
    if (depth === 3) return 'Medium'
    if (depth === 4) return 'Medium-Hard'
    if (depth === 5) return 'Hard'
    return 'Master'
  }

  const styleLabel = (style: 'aggressive' | 'positional' | 'balanced' | undefined): string => {
    if (style === 'aggressive') return 'Aggressive'
    if (style === 'positional') return 'Positional'
    return 'Balanced'
  }

  // Ocena v centipawnih -> znak + dve decimalki (npr. +0.42, -1.05, 0.00).
  const formatEvalCp = (cp: number): string => {
    if (cp === 0) return '0.00'
    const value = (cp / 100).toFixed(2)
    return cp > 0 ? `+${value}` : value
  }

  const formatSeconds = (ms: number): string => `${(ms / 1000).toFixed(1)}s`

  const exportedPgn = useMemo(() => exportPgn(gameState), [gameState])
  const aiProgress = gameState.aiProgress
  // Formatiranje PV vrstice (SAN) je razmeroma drago; memoiziramo ga, da se ne
  // preračunava ob vsakem re-renderju panelu (npr. ob predogledu poteze).
  const pvLine = useMemo(() => {
    if (!aiProgress || aiProgress.source !== 'search') return ''
    return formatPrincipalVariation(
      aiProgress.pv,
      gameState.board,
      gameState.currentPlayer,
      gameState.castlingRights,
      gameState.enPassantTarget,
      Math.floor(gameState.moveHistory.length / 2) + 1
    )
  }, [
    aiProgress,
    gameState.board,
    gameState.currentPlayer,
    gameState.castlingRights,
    gameState.enPassantTarget,
    gameState.moveHistory.length,
  ])

  return (
    <div className="control-panel">
      <section className="control-card control-card--status" aria-labelledby="game-status-title">
        <p className="control-card__eyebrow">Live overview</p>
        <h2 id="game-status-title" className="control-section-title">Game status</h2>
        <div role="status" aria-live="polite" aria-atomic="true">
          <div className="control-meta-row">
            <span className={`status-pill ${statusCopy.badgeClassName}`}>
              {statusCopy.badgeLabel}
            </span>
            {gameState.mode === 'pvai' && gameState.aiThinking && (
              <span className="status-pill status-pill--thinking">
                AI is thinking
              </span>
            )}
          </div>
          <h3 className="control-card__title">{statusCopy.title}</h3>
          <p>{statusCopy.description}</p>
        </div>
      </section>

      {(gameState.premove || gameState.premoveNotice) && (
        <section className="control-card control-card--premove" aria-labelledby="premove-title">
          <p className="control-card__eyebrow">Queued move</p>
          <h2 id="premove-title" className="control-section-title">Premove</h2>
          <div role="status" aria-live="polite" aria-atomic="true" data-testid="premove-notice">
            {gameState.premove && (
              <p className="control-card__title">
                {gameState.premove.from} → {gameState.premove.to}
              </p>
            )}
            <p className={gameState.premove ? undefined : 'control-card__title'} data-testid="premove-announcement">
              {gameState.premoveNotice ? PREMOVE_NOTICE_TEXT[gameState.premoveNotice] : ''}
            </p>
          </div>
          {gameState.premove && (
            <button
              onClick={() => onCancelPremove?.()}
              className="control-button control-button--secondary"
            >
              Cancel premove
            </button>
          )}
        </section>
      )}

      {gameState.mode === 'pvai' && gameState.aiError && (
        <section className="control-card control-card--danger" aria-labelledby="ai-error-title">
          <p className="control-card__eyebrow">Engine recovery</p>
          <h2 id="ai-error-title" className="control-section-title">AI turn interrupted</h2>
          <div role="alert" data-testid="ai-error">
            <p className="control-card__title">{gameState.aiError}</p>
          </div>
          <button
            type="button"
            onClick={onRetryAI}
            className="control-button control-button--primary"
          >
            Retry AI move
          </button>
        </section>
      )}

      {gameState.mode === 'pvai' && gameState.aiThinking && aiProgress && (
        <section className="control-card control-card--thinking" aria-labelledby="ai-progress-title">
          <p className="control-card__eyebrow">Engine telemetry</p>
          <h2 id="ai-progress-title" className="control-section-title">AI is thinking…</h2>
          <div role="status" aria-live="polite" aria-atomic="true" data-testid="ai-progress">
            {aiProgress.source === 'book' ? (
              <p className="control-card__title">
                Opening book{aiProgress.pv[0] ? `: ${aiProgress.pv[0].from} → ${aiProgress.pv[0].to}` : ''}
              </p>
            ) : aiProgress.source === 'fallback' ? (
              <p className="control-card__title">Time limit reached</p>
            ) : (
              <>
                <p className="control-card__title">
                  Search depth: {aiProgress.depth} / {aiProgress.maxDepth}
                </p>
                <p>Eval: {formatEvalCp(aiProgress.scoreCp)}</p>
                <p>PV line: {pvLine || '—'}</p>
              </>
            )}
            <p>
              Elapsed: {formatSeconds(aiProgress.elapsedMs)} (timeout: {formatSeconds(aiProgress.timeBudgetMs)})
            </p>
          </div>
        </section>
      )}

      <section className="control-card" aria-labelledby="match-settings-title">
        <p className="control-card__eyebrow">Session setup</p>
        <h2 id="match-settings-title" className="control-section-title">Match settings</h2>
        <div className="control-meta-row">
          <span className="status-pill status-pill--muted">Current mode</span>
          <span className="control-card__title">{currentModeLabel}</span>
        </div>
        <div className="control-button-stack">
          <button
            onClick={onToggleMode}
            className="control-button control-button--primary"
          >
            Toggle game mode
          </button>
          <button
            onClick={onToggleOrientation}
            className="control-button control-button--secondary"
          >
            Flip board
          </button>
        </div>

        <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          <label htmlFor="board-theme" className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
            Board theme: {getBoardThemePalette(gameState.boardTheme).label}
          </label>
          <select
            id="board-theme"
            aria-label="Board theme"
            value={gameState.boardTheme}
            onChange={(e) => onSetBoardTheme(e.target.value as BoardTheme)}
            className="w-full rounded-xl border border-white/10 bg-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
          >
            {BOARD_THEMES.map((theme) => (
              <option key={theme.id} value={theme.id}>
                {theme.label}
              </option>
            ))}
          </select>
        </div>

        {gameState.mode === 'pvai' && aiSettings && (
          <div className="ai-settings-stack" style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <p className="control-card__eyebrow" style={{ marginTop: '0.25rem' }}>AI difficulty &amp; style</p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <label htmlFor="ai-depth" className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                Difficulty: {difficultyLabel(aiSettings.depth ?? 3)}
              </label>
              <select
                id="ai-depth"
                aria-label="AI Difficulty"
                value={aiSettings.depth ?? 3}
                onChange={(e) => onSetAiSettings({ depth: Number(e.target.value) })}
                className="w-full rounded-xl border border-white/10 bg-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
              >
                <option value={1}>Easy (depth 1)</option>
                <option value={2}>Easy-Medium (depth 2)</option>
                <option value={3}>Medium (depth 3)</option>
                <option value={4}>Medium-Hard (depth 4)</option>
                <option value={5}>Hard (depth 5)</option>
                <option value={6}>Master (depth 6)</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <label htmlFor="ai-style" className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                Play style: {styleLabel(aiSettings.style)}
              </label>
              <select
                id="ai-style"
                aria-label="AI Play Style"
                value={aiSettings.style ?? 'balanced'}
                onChange={(e) => onSetAiSettings({ style: e.target.value as 'aggressive' | 'positional' | 'balanced' })}
                className="w-full rounded-xl border border-white/10 bg-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
              >
                <option value="balanced">Balanced</option>
                <option value="aggressive">Aggressive</option>
                <option value="positional">Positional</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <label htmlFor="ai-side" className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                AI plays as: {aiSettings.aiPlays === 'white' ? 'White' : 'Black'}
              </label>
              <select
                id="ai-side"
                aria-label="AI Side"
                value={aiSettings.aiPlays}
                onChange={(e) => onSetAiSettings({ aiPlays: e.target.value as 'white' | 'black' })}
                className="w-full rounded-xl border border-white/10 bg-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
              >
                <option value="black">Black (you play White)</option>
                <option value="white">White (you play Black)</option>
              </select>
            </div>
          </div>
        )}
      </section>

      <section className="control-card" aria-labelledby="history-actions-title">
        <p className="control-card__eyebrow">Timeline controls</p>
        <h2 id="history-actions-title" className="control-section-title">History actions</h2>
        <div className="control-button-stack">
          <button
            onClick={onUndoMove}
            disabled={gameState.moveHistory.length === 0}
            className="control-button control-button--secondary"
          >
            Undo move
          </button>
          <button
            onClick={onRedoMove}
            disabled={gameState.redoHistory.length === 0}
            className="control-button control-button--secondary"
          >
            Redo move
          </button>
        </div>
      </section>

      <section className="control-card" aria-labelledby="move-history-title">
        <p className="control-card__eyebrow">Notation log</p>
        <h2 id="move-history-title" className="control-section-title">Move history</h2>
        <div className="history-panel">
          {gameState.moveHistory.length === 0 ? (
            <p className="history-panel__empty">No moves yet</p>
          ) : (
            gameState.moveHistory.map((move, index) => {
              // Predogled poteze (issue #13): ob hoveru ali fokusu vrstice se
              // izvorno in ciljno polje označita na plošči; ob izgubi fokusa/hoverja se počisti.
              const preview = { from: move.from, to: move.to }
              return (
                <button
                  key={`${move.from}-${move.to}-${index}`}
                  type="button"
                  className="history-row"
                  aria-label={`Move ${index + 1}: ${move.notation}, ${move.from} to ${move.to}`}
                  onMouseEnter={() => onPreviewMove(preview)}
                  onMouseLeave={() => onPreviewMove(null)}
                  onFocus={() => onPreviewMove(preview)}
                  onBlur={() => onPreviewMove(null)}
                >
                  <span className="history-row__index">{index + 1}.</span>
                  <span className="history-row__notation">{move.notation}</span>
                  <span className="history-row__path">
                    {move.from} → {move.to}
                  </span>
                </button>
              )
            })
          )}
        </div>
      </section>

      <section className="control-card" aria-labelledby="pgn-title">
        <p className="control-card__eyebrow">Portable game</p>
        <h2 id="pgn-title" className="control-section-title">PGN</h2>
        <p>Undo and redo step through the loaded game.</p>
        <label htmlFor="pgn-text" className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-200">
          PGN
        </label>
        <textarea
          id="pgn-text"
          value={pgnText}
          onChange={(event) => setPgnText(event.target.value)}
          rows={6}
          spellCheck={false}
          className="mt-2 w-full rounded-xl border border-white/10 bg-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        />
        {pgnError && (
          <p role="alert" className="mt-2 text-sm text-rose-200">{pgnError}</p>
        )}
        <div className="control-button-stack">
          <button type="button" onClick={handleImportPgn} className="control-button control-button--primary">
            Import PGN
          </button>
          <button type="button" onClick={handleExportPgn} className="control-button control-button--secondary">
            Export PGN
          </button>
          <a
            className="control-button control-button--secondary"
            href={`data:text/plain;charset=utf-8,${encodeURIComponent(exportedPgn)}`}
            download="game.pgn"
          >
            Download PGN
          </a>
        </div>
        <label htmlFor="pgn-file" className="mt-3 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-200">
          Import PGN file
          <input
            id="pgn-file"
            type="file"
            accept=".pgn,text/plain"
            onChange={handlePgnFile}
            className="mt-2 block w-full text-sm text-slate-100"
          />
        </label>
      </section>

      <section className="control-card" aria-labelledby="photo-title">
        <p className="control-card__eyebrow">Position</p>
        <h2 id="photo-title" className="control-section-title">Board photo</h2>
        <p>Read a straight-on board. A photo does not show whose turn it is.</p>
        <label htmlFor="photo-file" className="mt-3 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-200">
          Board photo
          <input
            id="photo-file"
            type="file"
            accept="image/*"
            onChange={handlePhotoFile}
            className="mt-2 block w-full text-sm text-slate-100"
          />
        </label>
        <label htmlFor="photo-side" className="mt-3 block text-xs font-semibold uppercase tracking-[0.18em] text-slate-200">
          Side to move
        </label>
        <select
          id="photo-side"
          value={photoSide}
          onChange={(event) => setPhotoSide(event.target.value === 'b' ? 'b' : 'w')}
          className="mt-2 w-full rounded-xl border border-white/10 bg-slate-800 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400"
        >
          <option value="w">White</option>
          <option value="b">Black</option>
        </select>
        <label className="mt-3 flex items-center gap-2 text-sm text-slate-100">
          <input
            type="checkbox"
            checked={photoBlackAtBottom}
            onChange={(event) => setPhotoBlackAtBottom(event.target.checked)}
          />
          Black at the bottom
        </label>
        {photoError && (
          <p role="alert" className="mt-2 text-sm text-rose-200">{photoError}</p>
        )}
        {photoFen && !photoError && (
          <p role="status" className="mt-2 text-sm text-slate-200">Loaded {photoFen}</p>
        )}
        <div className="control-button-stack">
          <button type="button" onClick={handleLoadPhoto} className="control-button control-button--primary">
            Load photo
          </button>
        </div>
      </section>

      <section className="control-card control-card--danger">
        <p className="control-card__eyebrow">Danger zone</p>
        <h2 className="control-card__title">Reset current match</h2>
        <button
          onClick={openReset}
          className="control-button control-button--danger"
        >
          Reset game
        </button>
      </section>

      <ConfirmationDialog
        isOpen={showResetDialog}
        title="Reset Game?"
        message="This will clear the current board and move history and reset to the starting position."
        confirmText="Reset Game"
        cancelText="Cancel"
        onConfirm={handleConfirmReset}
        onCancel={handleCancelReset}
      />
    </div>
  )
}

export default React.memo(GameControls)
