import type { GameAction, GameState, PromotionPiece, Square } from '../types/chess'
import { generatePositionKey } from '../utils/chessUtils'
import { getPieceAtSquare } from '../utils/board'
import { computeGameStatus, getValidMoves } from '../utils/moveValidation'
import { loadFen } from '../utils/fen'
import {
  applyMoveToState,
  createMoveFromState,
  isLegalMoveForTurn,
  seedPositionCounts,
} from '../hooks/moveStateHelpers'
import { LESSONS, type LessonTask } from './lessons'

const TERMINAL = new Set<GameState['gameStatus']>(['checkmate', 'stalemate', 'draw'])

function taskOf(state: GameState): LessonTask | null {
  const lesson = LESSONS[state.tutorialLesson]
  if (!lesson) return null
  return lesson.tasks[state.tutorialTaskIndex] ?? null
}

function incorrect(state: GameState): GameState {
  return {
    ...state,
    selectedSquare: null,
    validMoves: [],
    pendingPromotion: null,
    tutorialFeedback: 'incorrect',
  }
}

function fromFen(base: GameState, fen: string): GameState {
  const loaded = loadFen(fen)
  const gameStatus = computeGameStatus(
    loaded.board,
    loaded.turn,
    loaded.castlingRights,
    loaded.enPassantTarget
  )
  return seedPositionCounts({
    ...base,
    board: loaded.board,
    currentPlayer: loaded.turn,
    castlingRights: loaded.castlingRights,
    enPassantTarget: loaded.enPassantTarget,
    halfMoveClock: loaded.halfMoveClock,
    positionCounts: {},
    moveHistory: [],
    redoHistory: [],
    redoGroups: [],
    gameStatus,
    isInCheck: gameStatus === 'check' || gameStatus === 'checkmate',
    selectedSquare: null,
    validMoves: [],
    pendingPromotion: null,
    premove: null,
    premoveNotice: null,
    aiThinking: false,
    aiProgress: null,
    aiError: null,
  })
}

export function playLessonScript(
  state: GameState,
  from: Square,
  to: Square,
  promotion?: PromotionPiece,
  timestamp?: Date
): GameState {
  if (!isLegalMoveForTurn(state, { from, to, promotion })) {
    throw new Error(`Lesson script ${from}-${to} is not legal`)
  }
  const move = createMoveFromState(state, from, to, promotion, timestamp)
  if (!move) throw new Error(`Lesson script ${from}-${to} has no piece`)
  return applyMoveToState(state, move)
}

function withPrior(state: GameState, task: LessonTask): GameState {
  const count = task.priorTargetOccurrences
  if (!count) return state
  const after = playLessonScript(state, task.from, task.to, task.promotion)
  const key = generatePositionKey(after.board, after.currentPlayer, after.castlingRights, after.enPassantTarget)
  return {
    ...state,
    positionCounts: { ...state.positionCounts, [key]: count },
  }
}

function loadTask(base: GameState, lessonIndex: number, taskIndex: number): GameState {
  const task = LESSONS[lessonIndex].tasks[taskIndex]
  const placed = task.fen
    ? fromFen(base, task.fen)
    : {
        ...base,
        selectedSquare: null,
        validMoves: [],
        pendingPromotion: null,
        premove: null,
        premoveNotice: null,
      }
  const counted = withPrior(placed, task)
  return {
    ...counted,
    mode: 'tutorial',
    tutorialLesson: lessonIndex,
    tutorialTaskIndex: taskIndex,
    tutorialFeedback: null,
    tutorialHold: false,
  }
}

function enter(state: GameState, lessonIndex: number, fresh: GameState): GameState {
  const base: GameState = {
    ...fresh,
    boardTheme: state.boardTheme,
    orientation: state.orientation,
    aiSettings: state.aiSettings,
    aiRevision: state.aiRevision + 1,
    mode: 'tutorial',
  }
  return loadTask(base, lessonIndex, 0)
}

function finish(state: GameState, applied: GameState, timestamp: Date): GameState {
  const task = taskOf(state)
  let next = applied
  const reply = task?.reply
  if (reply) next = playLessonScript(next, reply.from, reply.to, undefined, timestamp)

  const lesson = LESSONS[state.tutorialLesson]
  const last = state.tutorialTaskIndex + 1 >= lesson.tasks.length
  const nextTask = lesson.tasks[state.tutorialTaskIndex + 1]
  const cleared = {
    ...next,
    tutorialFeedback: null,
    selectedSquare: null,
    validMoves: [],
    pendingPromotion: null,
  }
  // A new diagram, or a finished game, stays up until the learner asks for the next task.
  if (!last && (TERMINAL.has(next.gameStatus) || !!nextTask?.fen)) {
    return { ...cleared, tutorialHold: true }
  }
  if (last) {
    return {
      ...cleared,
      tutorialTaskIndex: state.tutorialTaskIndex + 1,
      tutorialHold: false,
    }
  }
  return loadTask(next, state.tutorialLesson, state.tutorialTaskIndex + 1)
}

function answer(
  state: GameState,
  from: Square,
  to: Square,
  promotion: PromotionPiece | undefined,
  timestamp: Date
): GameState {
  const task = taskOf(state)
  if (!task || state.tutorialHold) return state
  if (from !== task.from || to !== task.to || state.selectedSquare !== from) return incorrect(state)
  if (task.promotion && !promotion) {
    if (!isLegalMoveForTurn(state, { from, to })) return incorrect(state)
    return {
      ...state,
      pendingPromotion: { from, to, color: state.currentPlayer },
      selectedSquare: from,
      tutorialFeedback: null,
    }
  }
  if (task.promotion && promotion !== task.promotion) return incorrect(state)
  if (!isLegalMoveForTurn(state, { from, to, promotion })) return incorrect(state)
  const move = createMoveFromState(state, from, to, promotion, timestamp)
  if (!move) return incorrect(state)
  return finish(state, applyMoveToState(state, move), timestamp)
}

function selectSquare(state: GameState, square: Square, timestamp: Date): GameState {
  const task = taskOf(state)
  if (state.tutorialHold || state.pendingPromotion || !task) return state
  if (state.selectedSquare === task.from && square !== task.from) {
    return answer(state, task.from, square, undefined, timestamp)
  }
  const piece = getPieceAtSquare(state.board, square)
  if (square === task.from && piece && piece.color === state.currentPlayer) {
    return {
      ...state,
      selectedSquare: square,
      validMoves: getValidMoves(state.board, square, piece.color, state.castlingRights, state.enPassantTarget),
      tutorialFeedback: null,
    }
  }
  if (state.selectedSquare === square) {
    return { ...state, selectedSquare: null, validMoves: [] }
  }
  return incorrect(state)
}

function continueLesson(state: GameState, fresh: GameState): GameState {
  if (state.mode !== 'tutorial' || state.tutorialLesson >= LESSONS.length) return state
  if (state.tutorialHold) return loadTask(state, state.tutorialLesson, state.tutorialTaskIndex + 1)
  const lesson = LESSONS[state.tutorialLesson]
  if (state.tutorialTaskIndex < lesson.tasks.length) return state
  if (state.tutorialLesson + 1 < LESSONS.length) return enter(state, state.tutorialLesson + 1, fresh)
  return {
    ...state,
    tutorialLesson: LESSONS.length,
    tutorialTaskIndex: 0,
    tutorialHold: false,
    tutorialFeedback: null,
    selectedSquare: null,
    validMoves: [],
  }
}

export function reduceLesson(state: GameState, action: GameAction, fresh: GameState): GameState | null {
  switch (action.type) {
    case 'START_TUTORIAL':
      return enter(state, 0, fresh)
    case 'SELECT_LESSON':
      if (!Number.isInteger(action.lesson) || action.lesson < 0 || action.lesson >= LESSONS.length) return state
      return enter(state, action.lesson, fresh)
    case 'EXIT_TUTORIAL':
      if (state.mode !== 'tutorial') return state
      return {
        ...fresh,
        boardTheme: state.boardTheme,
        orientation: state.orientation,
        aiRevision: state.aiRevision + 1,
      }
    case 'CONTINUE_LESSON':
      return continueLesson(state, fresh)
    case 'REPEAT_LESSON':
      if (state.mode !== 'tutorial') return state
      if (state.tutorialLesson >= LESSONS.length) return enter(state, 0, fresh)
      return enter(state, state.tutorialLesson, fresh)
    case 'SELECT_SQUARE':
      if (state.mode !== 'tutorial') return null
      return selectSquare(state, action.square, action.timestamp)
    case 'MAKE_MOVE':
      if (state.mode !== 'tutorial') return null
      return answer(state, action.from, action.to, undefined, action.timestamp)
    case 'COMPLETE_PROMOTION': {
      if (state.mode !== 'tutorial') return null
      const pending = state.pendingPromotion
      if (!pending) return state
      return answer(
        { ...state, selectedSquare: pending.from },
        pending.from,
        pending.to,
        action.piece,
        action.timestamp
      )
    }
    case 'UNDO_MOVE':
    case 'REDO_MOVE':
    case 'TOGGLE_MODE':
      if (state.mode !== 'tutorial') return null
      return state
    default:
      return null
  }
}
