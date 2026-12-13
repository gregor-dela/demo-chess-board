import { GameState, GameAction } from '../types/chess'
import { createInitialBoard, createInitialCastlingRights, generatePositionKey } from '../utils/chessUtils'
import { getPieceAtSquare } from '../utils/board'
import { getValidMoves, getPremoveMoves } from '../utils/moveValidation'
import { DEFAULT_BOARD_THEME } from '../utils/boardThemes'
import { applyMoveToState, undoMoveInState, redoMoveInState, createMoveFromState, isLegalMoveForTurn, isPromotionRank } from './moveStateHelpers'

export const AI_FAILURE_MESSAGE = 'AI could not finish this turn.'

/** Zaseje začetno pozicijo v `positionCounts`, da trikratno ponavljanje šteje tudi prvo pozicijo. */
export const seedPositionCounts = (state: GameState): GameState => {
  const key = generatePositionKey(
    state.board,
    state.currentPlayer,
    state.castlingRights,
    state.enPassantTarget
  )

  if (state.positionCounts?.[key]) {
    return state
  }

  return {
    ...state,
    positionCounts: {
      ...(state.positionCounts ?? {}),
      [key]: state.positionCounts?.[key] ?? 1,
    },
  }
}

// Initial game state
export const initialGameState: GameState = seedPositionCounts({
  board: createInitialBoard(),
  currentPlayer: 'white',
  moveHistory: [],
  redoHistory: [],
  gameStatus: 'active',
  selectedSquare: null,
  validMoves: [],
  isInCheck: false,
  castlingRights: createInitialCastlingRights(),
  enPassantTarget: null,
  pendingPromotion: null,
  orientation: 'whiteBottom'
  ,
  halfMoveClock: 0,
  positionCounts: {},
  mode: 'pvp',
  aiSettings: { aiPlays: 'black', depth: 3, moveTimeMs: 1200, autoAnalyze: false, style: 'balanced' },
  aiThinking: false,
  aiProgress: null,
  aiRevision: 0,
  aiError: null,
  boardTheme: DEFAULT_BOARD_THEME,
  premove: null,
  premoveNotice: null
})

/** Ali je aktiven premove način: v pvai, ko je na potezi AI in igra še poteka. */
const isPremoveTurn = (state: GameState): boolean =>
  state.mode === 'pvai' &&
  state.currentPlayer === (state.aiSettings?.aiPlays ?? 'black') &&
  (state.gameStatus === 'active' || state.gameStatus === 'check')

/** Poveča AI revizijo in počisti prehodno stanje AI ob spremembi pozicije/nastavitev/ponovitve. */
const advanceAiRevision = (prev: GameState, next: GameState): GameState => ({
  ...next,
  aiRevision: prev.aiRevision + 1,
  aiThinking: false,
  aiProgress: null,
  aiError: null,
})

// Game state reducer
export const gameReducer = (state: GameState, action: GameAction): GameState => {
  switch (action.type) {
    case 'SELECT_SQUARE': {
      if (state.gameStatus !== 'active' && state.gameStatus !== 'check') {
        return {
          ...state,
          selectedSquare: null,
          validMoves: []
        }
      }
      const { square } = action
      const piece = getPieceAtSquare(state.board, square)

      // If clicking on a valid target while having a selection, try to move (navadna poteza ali premove)
      if (state.selectedSquare && state.validMoves.includes(square)) {
        return gameReducer(state, { type: 'MAKE_MOVE', from: state.selectedSquare, to: square })
      }

      // Preklic: klik na izvorno polje obstoječega premove (ali na že izbrano polje)
      if (state.premove && state.premove.from === square) {
        return { ...state, premove: null, selectedSquare: null, validMoves: [] }
      }
      if (isPremoveTurn(state) && state.selectedSquare === square) {
        return { ...state, premove: null, selectedSquare: null, validMoves: [] }
      }

      // AI-jeva lastna figura (njen tok SELECT_SQUARE + MAKE_MOVE)
      if (piece && piece.color === state.currentPlayer) {
        const validMoves = getValidMoves(state.board, square, piece.color, state.castlingRights, state.enPassantTarget)
        return {
          ...state,
          selectedSquare: square,
          validMoves
        }
      }

      // Človekova figura med potezo AI → premove cilji
      if (piece && isPremoveTurn(state) && piece.color !== state.currentPlayer) {
        const validMoves = getPremoveMoves(state.board, square, piece.color, state.castlingRights, state.enPassantTarget)
        return {
          ...state,
          selectedSquare: square,
          validMoves
        }
      }

      // Otherwise, deselect
      return {
        ...state,
        selectedSquare: null,
        validMoves: []
      }
    }

    case 'DESELECT_SQUARE': {
      if (!state.selectedSquare && !state.premove) return state
      return {
        ...state,
        selectedSquare: null,
        validMoves: [],
        premove: null
      }
    }

    case 'MAKE_MOVE': {
      if (state.gameStatus !== 'active' && state.gameStatus !== 'check') {
        return state
      }
      const { from, to } = action
      const piece = getPieceAtSquare(state.board, from)

      if (!piece || !state.validMoves.includes(to)) {
        return state
      }

      // Premove: človekova figura med potezo AI → zabeleži vnaprej, ne izvedi
      if (isPremoveTurn(state) && piece.color !== state.currentPlayer) {
        return {
          ...state,
          premove: { from, to, pieceType: piece.type, color: piece.color },
          premoveNotice: 'set',
          selectedSquare: null,
          validMoves: []
        }
      }

      // Check for promotion candidate: pawn reaching back rank
      const toRank = parseInt(to[1])
      const willPromote = piece.type === 'pawn' && ((piece.color === 'white' && toRank === 8) || (piece.color === 'black' && toRank === 1))
      if (willPromote) {
        // Request promotion instead of finalizing the move now
        return {
          ...state,
          pendingPromotion: { from, to, color: piece.color },
          // Keep selection on from square for clarity
          selectedSquare: from,
        }
      }

      const move = createMoveFromState(state, from, to)
      if (!move) return state
      return advanceAiRevision(state, applyMoveToState(state, move))
    }

    case 'AI_MOVE': {
      if (action.revision !== state.aiRevision) return state
      if (state.mode !== 'pvai') return state
      if (state.gameStatus !== 'active' && state.gameStatus !== 'check') return state
      if (state.currentPlayer !== (state.aiSettings?.aiPlays ?? 'black')) return state
      if (state.pendingPromotion) return state

      if (!isLegalMoveForTurn(state, action.move)) {
        return {
          ...state,
          aiThinking: false,
          aiProgress: null,
          aiError: AI_FAILURE_MESSAGE,
        }
      }

      const piece = getPieceAtSquare(state.board, action.move.from)
      if (!piece) return state
      const promotion =
        piece.type === 'pawn' && isPromotionRank(action.move.to, piece.color)
          ? (action.move.promotion ?? 'queen')
          : undefined
      const move = createMoveFromState(state, action.move.from, action.move.to, promotion)
      if (!move) return state
      return advanceAiRevision(state, applyMoveToState(state, move))
    }

    case 'REQUEST_PROMOTION': {
      const { from, to, color } = action
      // Allow UI to request promotion explicitly (optional entrypoint)
      return {
        ...state,
        pendingPromotion: { from, to, color },
      }
    }

    case 'COMPLETE_PROMOTION': {
      const pp = state.pendingPromotion
      if (!pp) return state
      const move = createMoveFromState(state, pp.from, pp.to, action.piece)
      if (!move) return { ...state, pendingPromotion: null }
      return advanceAiRevision(state, { ...applyMoveToState(state, move), pendingPromotion: null })
    }

    case 'CANCEL_PROMOTION': {
      return {
        ...state,
        pendingPromotion: null,
        // Clear any selection/valid moves to reduce confusion
        selectedSquare: null,
        validMoves: [],
      }
    }

    case 'CLEAR_PREMOVE': {
      if (!state.premove) return state
      return { ...state, premove: null, premoveNotice: 'cancelled', selectedSquare: null, validMoves: [] }
    }

    case 'RESET_GAME':
      // Nova igra obdrži izbrano barvno temo plošče (uporabniška nastavitev) in poveča AI revizijo.
      return { ...initialGameState, boardTheme: state.boardTheme, aiRevision: state.aiRevision + 1 }

    case 'TOGGLE_ORIENTATION': {
      const next = state.orientation === 'whiteBottom' ? 'blackBottom' : 'whiteBottom'
      return { ...state, orientation: next }
    }
    case 'TOGGLE_MODE': {
      const next = (state.mode ?? 'pvp') === 'pvai' ? 'pvp' : 'pvai'
      return advanceAiRevision(state, { ...state, mode: next, premove: null, premoveNotice: null })
    }
    case 'SET_AI_SETTINGS': {
      return advanceAiRevision(state, {
        ...state,
        aiSettings: { ...(state.aiSettings ?? { aiPlays: 'black' }), ...action.settings },
        premove: null,
        premoveNotice: null,
      })
    }

    case 'UNDO_MOVE': {
      if (state.moveHistory.length === 0) return state
      const lastMove = state.moveHistory[state.moveHistory.length - 1]
      return advanceAiRevision(state, { ...undoMoveInState(state, lastMove), premove: null, premoveNotice: null })
    }

    case 'REDO_MOVE': {
      if (state.redoHistory.length === 0) return state
      const moveToRedo = state.redoHistory[state.redoHistory.length - 1]
      return advanceAiRevision(state, { ...redoMoveInState(state, moveToRedo), premove: null, premoveNotice: null })
    }

    case 'SET_VALID_MOVES':
      return {
        ...state,
        validMoves: action.moves
      }

    case 'UPDATE_GAME_STATUS':
      return {
        ...state,
        gameStatus: action.status
      }
    case 'SET_AI_THINKING':
      if (action.revision !== state.aiRevision) return state
      return {
        ...state,
        aiThinking: action.value,
        // Ob koncu razmišljanja počisti napredek, da kartica ne ostane vidna.
        aiProgress: action.value ? state.aiProgress : null
      }
    case 'SET_AI_PROGRESS':
      if (action.revision !== state.aiRevision) return state
      return {
        ...state,
        aiProgress: action.progress
      }
    case 'AI_FAILED':
      if (action.revision !== state.aiRevision) return state
      return {
        ...state,
        aiThinking: false,
        aiProgress: null,
        aiError: action.message,
      }
    case 'RETRY_AI': {
      if (state.mode !== 'pvai') return state
      if (state.gameStatus !== 'active' && state.gameStatus !== 'check') return state
      if (state.currentPlayer !== (state.aiSettings?.aiPlays ?? 'black')) return state
      if (state.pendingPromotion) return state
      return advanceAiRevision(state, state)
    }
    case 'SET_BOARD_THEME':
      return {
        ...state,
        boardTheme: action.theme
      }

    default:
      return state
  }
}
