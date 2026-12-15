import { GameState, GameAction, PendingPromotion, PromotionPiece } from '../types/chess'
import { createInitialBoard, createInitialCastlingRights, generatePositionKey } from '../utils/chessUtils'
import { getPieceAtSquare } from '../utils/board'
import { getValidMoves, getPremoveMoves, computeGameStatus } from '../utils/moveValidation'
import { QUIZ_POSITIONS, gradeQuiz, loadQuiz } from '../utils/coach'
import { DEFAULT_BOARD_THEME } from '../utils/boardThemes'
import {
  applyMoveToState,
  createMoveFromState,
  isLegalMoveForTurn,
  isPromotionRank,
  redoTurn,
  undoTurn,
} from './moveStateHelpers'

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
  redoGroups: [],
  gameStatus: 'active',
  selectedSquare: null,
  validMoves: [],
  isInCheck: false,
  castlingRights: createInitialCastlingRights(),
  enPassantTarget: null,
  pendingPromotion: null,
  orientation: 'whiteBottom',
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
  premoveNotice: null,
  coach: null,
})

/** Ali je aktiven premove način: v pvai, ko je na potezi AI in igra še poteka. */
const isPremoveTurn = (state: GameState): boolean =>
  state.mode === 'pvai' &&
  state.currentPlayer === (state.aiSettings?.aiPlays ?? 'black') &&
  (state.gameStatus === 'active' || state.gameStatus === 'check')

const isHumanPromotion = (
  state: GameState,
  { from, to, color }: PendingPromotion,
  promotion?: PromotionPiece
): boolean =>
  !isPremoveTurn(state) &&
  color === state.currentPlayer &&
  getPieceAtSquare(state.board, from)?.type === 'pawn' &&
  isPromotionRank(to, color) &&
  isLegalMoveForTurn(state, { from, to, promotion })

function loadCoach(state: GameState, index: number): GameState {
  const loaded = loadQuiz(QUIZ_POSITIONS[index])
  const gameStatus = computeGameStatus(loaded.board, loaded.turn, loaded.castlingRights, null)
  return seedPositionCounts({
    ...initialGameState,
    board: loaded.board,
    currentPlayer: loaded.turn,
    gameStatus,
    isInCheck: gameStatus === 'check' || gameStatus === 'checkmate',
    castlingRights: loaded.castlingRights,
    orientation: loaded.turn === 'white' ? 'whiteBottom' : 'blackBottom',
    boardTheme: state.boardTheme,
    aiSettings: state.aiSettings,
    positionCounts: {},
    coach: {
      index,
      hintLevel: 0,
      grade: null,
      attempt: (state.coach?.attempt ?? 0) + 1,
    },
  })
}

function gradeCoach(state: GameState): GameState {
  if (!state.coach) return state
  const grade = gradeQuiz(state.coach.index, state.moveHistory, state)
  if (state.coach.grade === grade) return state
  return { ...state, coach: { ...state.coach, grade } }
}

/** Počisti izbiro in njene veljavne cilje. */
export const clearSelection = (state: GameState): GameState => ({
  ...state,
  selectedSquare: null,
  validMoves: [],
})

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
      if (state.coach?.grade) return clearSelection(state)
      if (state.gameStatus !== 'active' && state.gameStatus !== 'check') {
        return clearSelection(state)
      }
      const { square } = action
      const piece = getPieceAtSquare(state.board, square)

      // Najprej razrešimo klik na ciljno polje že izbrane figure (navadna poteza ali premove, vključno s ponovnim zajemom).
      if (state.selectedSquare && state.validMoves.includes(square)) {
        const afterMove = gameReducer(state, {
          type: 'MAKE_MOVE',
          from: state.selectedSquare,
          to: square,
          timestamp: action.timestamp,
        })
        if (afterMove !== state) {
          return afterMove
        }
      }

      // Preklic premove: klik na izvorno polje obstoječega premove gre skozi enotno pot CLEAR_PREMOVE.
      if (state.premove && state.premove.from === square) {
        return gameReducer(state, { type: 'CLEAR_PREMOVE' })
      }
      if (isPremoveTurn(state) && state.selectedSquare === square) {
        return clearSelection(state)
      }

      // Med potezo AI lahko človek izbere le lastno figuro (nikoli figure AI).
      if (isPremoveTurn(state)) {
        if (piece && piece.color !== state.currentPlayer) {
          const validMoves = getPremoveMoves(state.board, square, piece.color, state.castlingRights, state.enPassantTarget)
          return {
            ...state,
            selectedSquare: square,
            validMoves,
          }
        }
        return clearSelection(state)
      }

      // Človekova poteza (PvP ali človek v PvAI): izberemo le figuro strani na potezi.
      if (piece && piece.color === state.currentPlayer) {
        const validMoves = getValidMoves(state.board, square, piece.color, state.castlingRights, state.enPassantTarget)
        return {
          ...state,
          selectedSquare: square,
          validMoves,
        }
      }

      // Otherwise, deselect
      return clearSelection(state)
    }

    case 'DESELECT_SQUARE': {
      if (state.premove) {
        return gameReducer(state, { type: 'CLEAR_PREMOVE' })
      }
      if (!state.selectedSquare) return state
      return clearSelection(state)
    }

    case 'MAKE_MOVE': {
      if (state.coach?.grade) return state
      if (state.gameStatus !== 'active' && state.gameStatus !== 'check') {
        return state
      }
      const { from, to } = action
      // Izvor spuščene poteze se mora ujemati z izbranim poljem (prepreči ponarejen drop).
      if (state.selectedSquare !== from) {
        return state
      }
      const piece = getPieceAtSquare(state.board, from)
      if (!piece) {
        return state
      }

      // Premove: na potezi AI je dovoljen le človekov premove s svežimi premove cilji.
      if (isPremoveTurn(state)) {
        if (piece.color === state.currentPlayer) {
          return state
        }
        const premoveTargets = getPremoveMoves(
          state.board,
          from,
          piece.color,
          state.castlingRights,
          state.enPassantTarget
        )
        if (!premoveTargets.includes(to)) {
          return state
        }
        return {
          ...state,
          premove: { from, to, pieceType: piece.type, color: piece.color },
          premoveNotice: 'set',
          selectedSquare: null,
          validMoves: [],
        }
      }

      // Navadna človekova poteza: vedno preverimo svežo zakonitost na živi plošči.
      if (!isLegalMoveForTurn(state, { from, to })) {
        return state
      }

      // Check for promotion candidate: pawn reaching back rank
      const willPromote = piece.type === 'pawn' && isPromotionRank(to, piece.color)
      if (willPromote) {
        // Request promotion instead of finalizing the move now
        return {
          ...state,
          pendingPromotion: { from, to, color: piece.color },
          // Keep selection on from square for clarity
          selectedSquare: from,
        }
      }

      const move = createMoveFromState(state, from, to, undefined, action.timestamp)
      if (!move) return state
      return gradeCoach(advanceAiRevision(state, applyMoveToState(state, move)))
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
      const move = createMoveFromState(state, action.move.from, action.move.to, promotion, action.timestamp)
      if (!move) return state
      return advanceAiRevision(state, applyMoveToState(state, move))
    }

    case 'REQUEST_PROMOTION': {
      if (!isHumanPromotion(state, action)) return state
      const { from, to, color } = action
      return {
        ...state,
        pendingPromotion: { from, to, color },
      }
    }

    case 'COMPLETE_PROMOTION': {
      const pp = state.pendingPromotion
      if (!pp) return state
      if (!isHumanPromotion(state, pp, action.piece)) {
        return { ...clearSelection(state), pendingPromotion: null }
      }
      const move = createMoveFromState(state, pp.from, pp.to, action.piece, action.timestamp)
      if (!move) return { ...clearSelection(state), pendingPromotion: null }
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
      if (state.coach) return state
      const next = (state.mode ?? 'pvp') === 'pvai' ? 'pvp' : 'pvai'
      return advanceAiRevision(state, {
        ...clearSelection(state),
        mode: next,
        premove: null,
        premoveNotice: null,
        pendingPromotion: null,
      })
    }
    case 'SET_AI_SETTINGS': {
      return advanceAiRevision(state, {
        ...clearSelection(state),
        aiSettings: { ...(state.aiSettings ?? { aiPlays: 'black' }), ...action.settings },
        premove: null,
        premoveNotice: null,
        pendingPromotion: null,
      })
    }

    case 'UNDO_MOVE': {
      const next = undoTurn(state)
      if (next === state) return state
      return advanceAiRevision(state, gradeCoach(next))
    }

    case 'REDO_MOVE': {
      const next = redoTurn(state)
      if (next === state) return state
      return advanceAiRevision(state, gradeCoach(next))
    }

    case 'START_QUIZ':
      return advanceAiRevision(state, loadCoach(state, 0))

    case 'NEXT_QUIZ':
      if (!state.coach) return state
      return advanceAiRevision(state, loadCoach(state, (state.coach.index + 1) % QUIZ_POSITIONS.length))

    case 'RETRY_QUIZ':
      if (!state.coach) return state
      return advanceAiRevision(state, loadCoach(state, state.coach.index))

    case 'REVEAL_HINT': {
      if (!state.coach || state.coach.hintLevel >= 3) return state
      const hintLevel = (state.coach.hintLevel + 1) as 1 | 2 | 3
      return { ...state, coach: { ...state.coach, hintLevel } }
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
