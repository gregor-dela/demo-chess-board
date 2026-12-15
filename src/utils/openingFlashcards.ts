import type { PlayerStorage } from './playerIdentity'

const DAY_MS = 24 * 60 * 60 * 1000

export type OpeningId = 'italian' | 'ruy-lopez' | 'sicilian' | 'queens-gambit' | 'kings-indian'
export type OpeningSide = 'white' | 'black'
export type LeitnerBox = 1 | 2 | 3 | 4

export interface OpeningLine {
  id: OpeningId
  name: string
  eco: string
  side: OpeningSide
  moves: readonly string[]
}

interface Flashcard {
  id: string
  openingId: OpeningId
  openingName: string
  prompt: string
  answer: string
}

interface CardSchedule {
  box: LeitnerBox
  dueAt: number
}

interface DayRecord {
  correct: number
  incorrect: number
  openings: string[]
  dueOpenings: string[]
}

export interface OpeningProgress {
  cards: Record<string, CardSchedule>
  days: Record<string, DayRecord>
}

export interface DrillCard {
  prompt: string
  box: LeitnerBox
  openingName: string
}

export type DrillFeedback =
  | { outcome: 'correct' }
  | { outcome: 'miss'; openingName: string; answer: string }

export interface Drill {
  progress: OpeningProgress
  openingId: OpeningId
  card: DrillCard | null
  feedback: DrillFeedback | null
  nextReview: string | null
  queue: Flashcard[]
  failed: ReadonlySet<string>
}

const INTERVAL_DAYS: Record<LeitnerBox, number> = { 1: 1, 2: 2, 3: 4, 4: 7 }

export const OPENINGS: readonly OpeningLine[] = [
  { id: 'italian', name: 'Italian Game', eco: 'C50', side: 'white', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'] },
  { id: 'ruy-lopez', name: 'Ruy Lopez', eco: 'C60', side: 'white', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'] },
  { id: 'sicilian', name: 'Sicilian Defence', eco: 'B20', side: 'black', moves: ['e4', 'c5'] },
  { id: 'queens-gambit', name: "Queen's Gambit", eco: 'D06', side: 'white', moves: ['d4', 'd5', 'c4'] },
  { id: 'kings-indian', name: "King's Indian Defence", eco: 'E60', side: 'black', moves: ['d4', 'Nf6', 'c4', 'g6'] },
]

const OPENING_BY_ID = Object.fromEntries(OPENINGS.map((opening) => [opening.id, opening])) as Record<
  OpeningId,
  OpeningLine
>

export function emptyProgress(): OpeningProgress {
  return { cards: {}, days: {} }
}

function utcDayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

function formatPrompt(moves: readonly string[]): string {
  if (moves.length === 0) return 'Your move'
  const parts: string[] = []
  for (let index = 0; index < moves.length; index += 1) {
    parts.push(index % 2 === 0 ? `${index / 2 + 1}. ${moves[index]}` : moves[index])
  }
  return parts.join(' ')
}

function cardsForOpening(openingId: OpeningId): Flashcard[] {
  const opening = OPENING_BY_ID[openingId]
  const cards: Flashcard[] = []
  for (let index = 0; index < opening.moves.length; index += 1) {
    const whiteToMove = index % 2 === 0
    if (whiteToMove !== (opening.side === 'white')) continue
    cards.push({
      id: `${opening.id}:${index}`,
      openingId: opening.id,
      openingName: opening.name,
      prompt: formatPrompt(opening.moves.slice(0, index)),
      answer: opening.moves[index],
    })
  }
  return cards
}

function normalizeSan(value: string): string {
  return value.trim().replace(/\s+/g, '').toLowerCase()
}

function answersMatch(given: string, expected: string): boolean {
  const answer = normalizeSan(given)
  return answer.length > 0 && answer === normalizeSan(expected)
}

function isBox(value: unknown): value is LeitnerBox {
  return value === 1 || value === 2 || value === 3 || value === 4
}

function scheduleFor(progress: OpeningProgress, cardId: string): CardSchedule {
  return progress.cards[cardId] ?? { box: 1, dueAt: 0 }
}

function isDue(dueAt: number, now: number): boolean {
  if (dueAt <= 0) return true
  return utcDayKey(dueAt) <= utcDayKey(now)
}

function nextBox(current: LeitnerBox, correct: boolean): LeitnerBox {
  if (!correct) return 1
  if (current === 1) return 2
  if (current === 2) return 3
  return 4
}

function gradeCard(progress: OpeningProgress, card: Flashcard, correct: boolean, now: number): OpeningProgress {
  const box = nextBox(scheduleFor(progress, card.id).box, correct)
  const key = utcDayKey(now)
  const previous = progress.days[key] ?? { correct: 0, incorrect: 0, openings: [], dueOpenings: [] }
  const openings = previous.openings.includes(card.openingId)
    ? previous.openings
    : [...previous.openings, card.openingId]
  return {
    cards: {
      ...progress.cards,
      [card.id]: { box, dueAt: now + INTERVAL_DAYS[box] * DAY_MS },
    },
    days: {
      ...progress.days,
      [key]: {
        correct: previous.correct + (correct ? 1 : 0),
        incorrect: previous.incorrect + (correct ? 0 : 1),
        openings,
        dueOpenings: previous.dueOpenings,
      },
    },
  }
}

function dueCards(progress: OpeningProgress, openingId: OpeningId, now: number): Flashcard[] {
  return cardsForOpening(openingId).filter((card) => isDue(scheduleFor(progress, card.id).dueAt, now))
}

function nextDueAt(progress: OpeningProgress, openingId: OpeningId, now: number): number | null {
  let next: number | null = null
  for (const card of cardsForOpening(openingId)) {
    const dueAt = scheduleFor(progress, card.id).dueAt
    if (isDue(dueAt, now)) continue
    if (next === null || dueAt < next) next = dueAt
  }
  return next
}

function everyCardDueAfter(progress: OpeningProgress, dayMs: number): boolean {
  for (const opening of OPENINGS) {
    for (const card of cardsForOpening(opening.id)) {
      const dueAt = scheduleFor(progress, card.id).dueAt
      if (dueAt <= 0 || utcDayKey(dueAt) <= utcDayKey(dayMs)) return false
    }
  }
  return true
}

function fillRestDays(progress: OpeningProgress, now: number): OpeningProgress {
  const today = utcDayKey(now)
  const earlier = Object.keys(progress.days).filter((key) => key < today).sort()
  if (earlier.length === 0) return progress
  let cursor = Date.parse(`${earlier[earlier.length - 1]}T00:00:00.000Z`) + DAY_MS
  let next = progress
  while (utcDayKey(cursor) < today) {
    const key = utcDayKey(cursor)
    if (!next.days[key]) {
      if (!everyCardDueAfter(next, cursor)) break
      next = {
        ...next,
        days: {
          ...next.days,
          [key]: { correct: 0, incorrect: 0, openings: [], dueOpenings: [] },
        },
      }
    }
    cursor += DAY_MS
  }
  return next
}

function prepareDay(progress: OpeningProgress, now: number): OpeningProgress {
  return snapshotDue(fillRestDays(progress, now), now)
}

function snapshotDue(progress: OpeningProgress, now: number): OpeningProgress {
  const key = utcDayKey(now)
  if (progress.days[key]) return progress
  const dueOpenings = OPENINGS.filter((opening) => dueCards(progress, opening.id, now).length > 0).map(
    (opening) => opening.id
  )
  return {
    ...progress,
    days: {
      ...progress.days,
      [key]: { correct: 0, incorrect: 0, openings: [], dueOpenings },
    },
  }
}

function present(card: Flashcard | undefined, progress: OpeningProgress): DrillCard | null {
  if (!card) return null
  return {
    prompt: card.prompt,
    openingName: card.openingName,
    box: scheduleFor(progress, card.id).box,
  }
}

function view(progress: OpeningProgress, openingId: OpeningId, queue: Flashcard[], failed: ReadonlySet<string>, feedback: DrillFeedback | null, now: number): Drill {
  const upcoming = nextDueAt(progress, openingId, now)
  return {
    progress,
    openingId,
    queue,
    failed,
    feedback,
    card: present(queue[0], progress),
    nextReview: queue.length === 0 && upcoming !== null ? utcDayKey(upcoming) : null,
  }
}

export function beginDrill(progress: OpeningProgress, openingId: OpeningId, now: number): Drill {
  const next = prepareDay(progress, now)
  return view(next, openingId, dueCards(next, openingId, now), new Set(), null, now)
}

export function submitAnswer(drill: Drill, san: string, now: number): Drill {
  const card = drill.queue[0]
  if (!card || san.trim() === '') return drill
  const correct = answersMatch(san, card.answer)
  const failed = new Set(drill.failed)
  let progress = prepareDay(drill.progress, now)
  if (!failed.has(card.id)) {
    progress = gradeCard(progress, card, correct, now)
    if (!correct) failed.add(card.id)
  }
  const queue = correct ? drill.queue.slice(1) : drill.queue
  const feedback: DrillFeedback = correct
    ? { outcome: 'correct' }
    : { outcome: 'miss', openingName: card.openingName, answer: card.answer }
  return view(progress, drill.openingId, queue, failed, feedback, now)
}

function qualifies(day: DayRecord | undefined): boolean {
  if (!day) return false
  const total = day.correct + day.incorrect
  if (day.dueOpenings.length === 0 && total === 0) return true
  if (total === 0) return false
  if (!day.dueOpenings.every((id) => day.openings.includes(id))) return false
  return day.correct / total >= 0.8
}

export function streakLength(progress: OpeningProgress, now: number): number {
  const todayKey = utcDayKey(now)
  let cursor = Date.parse(`${todayKey}T00:00:00.000Z`)
  if (!qualifies(progress.days[todayKey])) cursor -= DAY_MS
  let streak = 0
  while (streak < 3660) {
    const key = new Date(cursor).toISOString().slice(0, 10)
    if (!qualifies(progress.days[key])) break
    streak += 1
    cursor -= DAY_MS
  }
  return streak
}

function progressStorageKey(playerId: string): string {
  return `chess.opening.progress.${playerId}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readSchedule(value: unknown): CardSchedule | null {
  if (!isRecord(value) || !isBox(value.box)) return null
  if (typeof value.dueAt !== 'number' || !Number.isFinite(value.dueAt)) return null
  return { box: value.box, dueAt: value.dueAt }
}

function readDay(key: string, value: unknown): DayRecord | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !isRecord(value)) return null
  const { correct, incorrect, openings, dueOpenings } = value
  if (typeof correct !== 'number' || !Number.isInteger(correct) || correct < 0) return null
  if (typeof incorrect !== 'number' || !Number.isInteger(incorrect) || incorrect < 0) return null
  if (!Array.isArray(openings) || openings.some((opening) => typeof opening !== 'string')) return null
  if (!Array.isArray(dueOpenings) || dueOpenings.some((opening) => typeof opening !== 'string')) return null
  return { correct, incorrect, openings, dueOpenings }
}

export function loadOpeningProgress(storage: PlayerStorage, playerId: string): OpeningProgress {
  const raw = storage.getItem(progressStorageKey(playerId))
  if (raw === null) return emptyProgress()
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return emptyProgress()
    const cards: Record<string, CardSchedule> = {}
    if (isRecord(parsed.cards)) {
      for (const [id, value] of Object.entries(parsed.cards)) {
        const schedule = readSchedule(value)
        if (schedule) cards[id] = schedule
      }
    }
    const days: Record<string, DayRecord> = {}
    if (isRecord(parsed.days)) {
      for (const [key, value] of Object.entries(parsed.days)) {
        const day = readDay(key, value)
        if (day) days[key] = day
      }
    }
    return { cards, days }
  } catch {
    return emptyProgress()
  }
}

export function saveOpeningProgress(storage: PlayerStorage, playerId: string, progress: OpeningProgress): void {
  storage.setItem(progressStorageKey(playerId), JSON.stringify(progress))
}
