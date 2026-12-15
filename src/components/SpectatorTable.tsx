import React, { useEffect, useMemo, useRef, useState } from 'react'
import ChessBoard from './ChessBoard'
import PromotionDialog from './PromotionDialog'
import { getPieceAtSquare } from '../utils/board'
import { getValidMoves } from '../utils/moveValidation'
import type { PieceColor, PromotionPiece, Square } from '../types/chess'
import { browserGameStore, browserHintBus } from '../spectators/browser'
import { copyText } from '../spectators/copy'
import { openBoard, receiveHint, refreshFromStore, type BoardClient } from '../spectators/follow'
import { claimSeat, submitMove, type SubmitResult } from '../spectators/moves'
import { loadOrCreatePlayerId } from '../spectators/playerId'
import { watchUrl } from '../spectators/route'
import type { GameStore } from '../spectators/store'
import type { HintBus } from '../spectators/bus'

interface SpectatorTableProps {
  gameId: string
  playerId?: string
  store?: GameStore
  bus?: HintBus
  now?: () => number
  origin?: string
  writeText?: (value: string) => Promise<void>
}

function describeBoard(board: BoardClient): { title: string; description: string } {
  const last = board.state.moveHistory[board.state.moveHistory.length - 1]
  const lastLine = last ? `Last move ${last.notation}.` : 'No moves yet.'
  if (board.attendance === 'spectator') {
    return {
      title: 'Spectating',
      description: `You can watch moves. You cannot move pieces. ${lastLine}`,
    }
  }
  const side = board.attendance === 'white' ? 'White' : 'Black'
  const turn = board.state.currentPlayer === 'white' ? 'White to move' : 'Black to move'
  return {
    title: `You play ${side}`,
    description: `${turn}. ${lastLine}`,
  }
}

const SpectatorTable: React.FC<SpectatorTableProps> = ({
  gameId,
  playerId: playerIdProp,
  store,
  bus,
  now = Date.now,
  origin = window.location.origin,
  writeText,
}) => {
  const gameStore = useMemo(() => store ?? browserGameStore(), [store])
  const busRef = useRef<HintBus | null>(bus ?? null)
  const [playerId] = useState(() => playerIdProp ?? loadOrCreatePlayerId(window.sessionStorage))
  const [board, setBoard] = useState<BoardClient | null>(() => openBoard(gameStore, gameId, playerId))
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null)
  const [validMoves, setValidMoves] = useState<Square[]>([])
  const [pending, setPending] = useState<{ from: Square; to: Square; color: PieceColor } | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setBoard(openBoard(gameStore, gameId, playerId))
  }, [gameStore, gameId, playerId])

  useEffect(() => {
    const hintBus = bus ?? browserHintBus()
    busRef.current = hintBus
    const unsubscribe = hintBus.subscribe((hint) => {
      if (hint.gameId !== gameId) return
      setBoard((current) => {
        if (!current) return current
        return receiveHint(gameStore, current, hint, now()).board
      })
    })
    return () => {
      unsubscribe()
      if (!bus) hintBus.close()
      if (busRef.current === hintBus) busRef.current = bus ?? null
    }
  }, [bus, gameStore, gameId, now])

  useEffect(() => {
    const sync = () => {
      setBoard((current) => (current ? refreshFromStore(gameStore, current).board : current))
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync()
    }
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [gameStore])

  const revision = board?.revision ?? -1
  useEffect(() => {
    setSelectedSquare(null)
    setValidMoves([])
    setPending(null)
  }, [gameId, revision])

  const display = useMemo(() => {
    if (!board) return null
    return {
      ...board.state,
      orientation: board.attendance === 'black' ? 'blackBottom' as const : 'whiteBottom' as const,
      selectedSquare,
      validMoves,
      pendingPromotion: pending,
    }
  }, [board, selectedSquare, validMoves, pending])

  if (!board || !display) {
    return (
      <section className="control-card" aria-labelledby="spectator-missing-title">
        <h2 id="spectator-missing-title" className="control-section-title">Watched game</h2>
        <p role="status">This watched game is not available.</p>
      </section>
    )
  }

  const status = describeBoard(board)
  const url = watchUrl(origin, gameId)
  const canMove = board.attendance === board.state.currentPlayer

  const applyResult = (result: SubmitResult) => {
    if (result.ok) {
      busRef.current?.publish(result.hint)
      setBoard(openBoard(gameStore, gameId, playerId))
      return
    }
    if (result.error === 'promotion') {
      setPending({ from: result.from, to: result.to, color: result.color })
      return
    }
    setBoard((current) => (current ? refreshFromStore(gameStore, current).board : current))
  }

  const onSquareClick = (square: Square) => {
    if (!canMove || pending) return
    if (selectedSquare && validMoves.includes(square)) {
      applyResult(submitMove(gameStore, {
        gameId,
        playerId,
        from: selectedSquare,
        to: square,
        now: now(),
      }))
      return
    }
    const piece = getPieceAtSquare(board.state.board, square)
    if (piece && piece.color === board.state.currentPlayer) {
      setSelectedSquare(square)
      setValidMoves(getValidMoves(
        board.state.board,
        square,
        piece.color,
        board.state.castlingRights,
        board.state.enPassantTarget,
      ))
      return
    }
    setSelectedSquare(null)
    setValidMoves([])
  }

  const onPieceDrop = (from: Square, to: Square) => {
    if (!canMove || pending) return
    applyResult(submitMove(gameStore, {
      gameId,
      playerId,
      from,
      to,
      now: now(),
    }))
  }

  const onPromote = (piece: PromotionPiece) => {
    if (!pending) return
    const result = submitMove(gameStore, {
      gameId,
      playerId,
      from: pending.from,
      to: pending.to,
      promotion: piece,
      now: now(),
    })
    if (result.ok) {
      busRef.current?.publish(result.hint)
      setBoard(openBoard(gameStore, gameId, playerId))
    }
    setPending(null)
    if (!result.ok) {
      setBoard((current) => (current ? refreshFromStore(gameStore, current).board : current))
    }
  }

  const sitAsBlack = () => {
    const result = claimSeat(gameStore, { gameId, playerId, seat: 'black' })
    if (result.ok) setBoard(openBoard(gameStore, gameId, playerId))
  }

  return (
    <div className="game-layout">
      <div className="game-layout__board">
        <ChessBoard
          gameState={display}
          onSquareClick={onSquareClick}
          onPieceDrop={onPieceDrop}
          onDeselect={() => {
            setSelectedSquare(null)
            setValidMoves([])
          }}
        />
      </div>
      <div className="game-layout__panel">
        <section className="control-card control-card--status" aria-labelledby="spectator-status-title">
          <p className="control-card__eyebrow">Spectators</p>
          <h2 id="spectator-status-title" className="control-section-title">{status.title}</h2>
          <div role="status" aria-live="polite" aria-atomic="true">
            <p>{status.description}</p>
            {board.latencyMs !== null && (
              <p>
                {board.withinTarget
                  ? `Last move arrived in ${board.latencyMs} ms.`
                  : `Last move arrived in ${board.latencyMs} ms, past the 200 ms target.`}
              </p>
            )}
          </div>
          {board.attendance === 'spectator' && board.seats.black === null && (
            <button type="button" className="control-button control-button--primary" onClick={sitAsBlack}>
              Sit as Black
            </button>
          )}
          {board.state.moveHistory.length > 0 && (
            <ol aria-label="Moves" className="mt-3 space-y-1 text-sm text-slate-200">
              {board.state.moveHistory.map((move, index) => (
                <li key={`${move.notation}-${index}`}>{move.notation}</li>
              ))}
            </ol>
          )}
          <div className="mt-4 flex flex-col gap-2">
            <label htmlFor={`watch-link-${gameId}`} className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
              Watch link
            </label>
            <input
              id={`watch-link-${gameId}`}
              readOnly
              value={url}
              className="w-full rounded-xl border border-white/10 bg-slate-800 px-3 py-2 text-sm text-slate-100"
            />
            <button
              type="button"
              className="control-button control-button--secondary"
              onClick={() => {
                void copyText(url, writeText).then(setCopied)
              }}
            >
              {copied ? 'Copied' : 'Copy watch link'}
            </button>
            <a href="/" className="control-button control-button--secondary">Local game</a>
          </div>
        </section>
      </div>
      <PromotionDialog
        isOpen={pending !== null}
        color={pending?.color ?? 'white'}
        onSelect={onPromote}
        onCancel={() => setPending(null)}
      />
    </div>
  )
}

export default SpectatorTable
