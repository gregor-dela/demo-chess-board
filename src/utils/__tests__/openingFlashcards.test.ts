import { describe, expect, it } from 'vitest'
import { loadOrCreatePlayer, PLAYER_SESSION_KEY, type PlayerStorage } from '../playerIdentity'
import {
  OPENINGS,
  beginDrill,
  emptyProgress,
  loadOpeningProgress,
  saveOpeningProgress,
  streakLength,
  submitAnswer,
  type OpeningId,
  type OpeningProgress,
} from '../openingFlashcards'

const DAY = 24 * 60 * 60 * 1000
const PLAYER_ID = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'
const OTHER_ID = 'b2c3d4e5-f6a7-4890-b123-456789abcdef'
const START = Date.UTC(2026, 0, 10, 12, 0, 0)

const REPLY: Record<OpeningId, Record<string, string>> = {
  italian: {
    'Your move': 'e4',
    '1. e4 e5': 'Nf3',
    '1. e4 e5 2. Nf3 Nc6': 'Bc4',
  },
  'ruy-lopez': {
    'Your move': 'e4',
    '1. e4 e5': 'Nf3',
    '1. e4 e5 2. Nf3 Nc6': 'Bb5',
  },
  sicilian: { '1. e4': 'c5' },
  'queens-gambit': { 'Your move': 'd4', '1. d4 d5': 'c4' },
  'kings-indian': { '1. d4': 'Nf6', '1. d4 Nf6 2. c4': 'g6' },
}

function replyFor(openingId: OpeningId, prompt: string): string {
  const reply = REPLY[openingId][prompt]
  if (!reply) throw new Error(`missing reply for ${openingId} ${prompt}`)
  return reply
}

function memoryStorage(initial: Record<string, string> = {}): PlayerStorage & { items: Map<string, string> } {
  const items = new Map(Object.entries(initial))
  return {
    items,
    getItem(key) {
      return items.has(key) ? items.get(key)! : null
    },
    setItem(key, value) {
      items.set(key, value)
    },
    removeItem(key) {
      items.delete(key)
    },
  }
}

function clearAll(progress: OpeningProgress, now: number): OpeningProgress {
  let next = progress
  for (const opening of OPENINGS) {
    let drill = beginDrill(next, opening.id, now)
    while (drill.card) {
      const answered = submitAnswer(drill, replyFor(opening.id, drill.card.prompt), now)
      if (answered.card?.prompt === drill.card.prompt) throw new Error(`stuck on ${opening.id}`)
      drill = answered
    }
    next = drill.progress
  }
  return next
}

function studyDay(progress: OpeningProgress, now: number, miss: OpeningId[] = []): OpeningProgress {
  let next = progress
  for (const opening of OPENINGS) {
    let drill = beginDrill(next, opening.id, now)
    next = drill.progress
    if (!drill.card) continue
    const wrong = miss.includes(opening.id)
    drill = submitAnswer(drill, wrong ? 'e5' : replyFor(opening.id, drill.card.prompt), now)
    if (wrong) drill = submitAnswer(drill, 'e6', now)
    next = drill.progress
  }
  return next
}

function keepStreak(progress: OpeningProgress, fromDay: number, toDay: number): OpeningProgress {
  let next = progress
  for (let day = fromDay; day <= toDay; day += 1) {
    next = studyDay(next, Date.UTC(2026, 0, day, 12))
  }
  return next
}

function progressKey(storage: { items: Map<string, string> }): string {
  const keys = [...storage.items.keys()].filter((key) => key !== PLAYER_SESSION_KEY)
  expect(keys).toHaveLength(1)
  expect(keys[0]).not.toBe('user_id')
  return keys[0]
}

describe('opening flashcards', () => {
  it('asks for the learner reply in each standard line', () => {
    expect(OPENINGS.map((opening) => [opening.name, opening.eco, opening.side])).toEqual([
      ['Italian Game', 'C50', 'white'],
      ['Ruy Lopez', 'C60', 'white'],
      ['Sicilian Defence', 'B20', 'black'],
      ["Queen's Gambit", 'D06', 'white'],
      ["King's Indian Defence", 'E60', 'black'],
    ])

    const sicilian = beginDrill(emptyProgress(), 'sicilian', START)
    expect(sicilian.card).toEqual({ prompt: '1. e4', box: 1, openingName: 'Sicilian Defence' })
    expect(submitAnswer(sicilian, 'e5', START).feedback).toEqual({
      outcome: 'miss',
      openingName: 'Sicilian Defence',
      answer: 'c5',
    })

    let spanish = beginDrill(emptyProgress(), 'ruy-lopez', START)
    expect(spanish.card?.prompt).toBe('Your move')
    spanish = submitAnswer(spanish, 'e4', START)
    expect(spanish.card?.prompt).toBe('1. e4 e5')
    spanish = submitAnswer(spanish, 'NF3', START)
    expect(spanish.card?.prompt).toBe('1. e4 e5 2. Nf3 Nc6')
    spanish = submitAnswer(spanish, 'b b5', START)
    expect(spanish.card).toBeNull()

    let gambit = beginDrill(emptyProgress(), 'queens-gambit', START)
    expect(gambit.card?.prompt).toBe('Your move')
    gambit = submitAnswer(gambit, 'd4', START)
    expect(gambit.card?.prompt).toBe('1. d4 d5')

    let italian = beginDrill(emptyProgress(), 'italian', START)
    italian = submitAnswer(italian, 'e4', START)
    italian = submitAnswer(italian, 'Nf3', START)
    expect(italian.card?.prompt).toBe('1. e4 e5 2. Nf3 Nc6')
    italian = submitAnswer(italian, 'Bc4', START)
    expect(italian.card).toBeNull()

    let indian = beginDrill(emptyProgress(), 'kings-indian', START)
    expect(indian.card?.prompt).toBe('1. d4')
    indian = submitAnswer(indian, 'Nf6', START)
    expect(indian.card?.prompt).toBe('1. d4 Nf6 2. c4')
    indian = submitAnswer(indian, 'g6', START)
    expect(indian.card).toBeNull()
  })

  it('moves a correct reply through 2, 4, and 7 day gaps and keeps the top box', () => {
    let drill = submitAnswer(beginDrill(emptyProgress(), 'sicilian', START), ' c5 ', START)
    expect(drill.feedback).toEqual({ outcome: 'correct' })
    expect(drill.card).toBeNull()
    expect(drill.nextReview).toBe('2026-01-12')
    expect(beginDrill(drill.progress, 'sicilian', START).card).toBeNull()

    drill = beginDrill(drill.progress, 'sicilian', START + 2 * DAY)
    expect(drill.card).toMatchObject({ box: 2, prompt: '1. e4' })
    drill = submitAnswer(drill, 'c5', START + 2 * DAY)
    expect(drill.nextReview).toBe('2026-01-16')

    drill = beginDrill(drill.progress, 'sicilian', START + 6 * DAY)
    expect(drill.card?.box).toBe(3)
    drill = submitAnswer(drill, 'c5', START + 6 * DAY)
    expect(drill.nextReview).toBe('2026-01-23')

    drill = beginDrill(drill.progress, 'sicilian', START + 13 * DAY)
    expect(drill.card?.box).toBe(4)
    drill = submitAnswer(drill, 'c5', START + 13 * DAY)
    expect(drill.nextReview).toBe('2026-01-30')
    expect(beginDrill(drill.progress, 'sicilian', START + 20 * DAY).card?.box).toBe(4)
  })

  it('keeps a missed card in front until the retry is right', () => {
    let drill = beginDrill(emptyProgress(), 'italian', START)
    drill = submitAnswer(drill, 'e5', START)
    expect(drill.card?.prompt).toBe('Your move')
    drill = submitAnswer(drill, 'e4', START)
    expect(drill.card?.prompt).toBe('1. e4 e5')
  })

  it('counts the rest day between reviews and shows a card due later that same day', () => {
    const first = Date.UTC(2026, 0, 10, 12)
    const dueMorning = Date.UTC(2026, 0, 12, 10)
    const dueNoon = Date.UTC(2026, 0, 12, 12)
    let progress = clearAll(emptyProgress(), first)
    expect(streakLength(progress, first)).toBe(1)
    expect(beginDrill(progress, 'sicilian', dueMorning).card?.prompt).toBe('1. e4')
    progress = clearAll(progress, dueNoon)
    expect(streakLength(progress, dueNoon)).toBe(3)
  })

  it('does not treat one answer after midnight as a finished day', () => {
    const started = beginDrill(emptyProgress(), 'sicilian', Date.UTC(2026, 0, 10, 23, 50))
    const answered = submitAnswer(started, 'c5', Date.UTC(2026, 0, 11, 0, 10))
    expect(streakLength(answered.progress, Date.UTC(2026, 0, 11, 0, 10))).toBe(0)
  })

  it('shows the SAN after a miss, repeats the card, and does not promote the retry', () => {
    let drill = beginDrill(emptyProgress(), 'sicilian', START)
    drill = submitAnswer(drill, 'e5', START)
    expect(drill.feedback).toEqual({
      outcome: 'miss',
      openingName: 'Sicilian Defence',
      answer: 'c5',
    })
    expect(drill.card).toMatchObject({ prompt: '1. e4', box: 1 })
    expect(submitAnswer(drill, '   ', START)).toBe(drill)

    drill = submitAnswer(drill, 'e6', START)
    expect(drill.card?.prompt).toBe('1. e4')
    drill = submitAnswer(drill, 'c5', START)
    expect(drill.feedback).toEqual({ outcome: 'correct' })
    expect(drill.card).toBeNull()
    expect(drill.nextReview).toBe('2026-01-11')

    const retry = beginDrill(drill.progress, 'sicilian', START + DAY)
    expect(retry.card).toMatchObject({ prompt: '1. e4', box: 1 })
  })

  it('keeps an 80 percent day when the repeated miss is not graded twice', () => {
    const progress = studyDay(emptyProgress(), START, ['sicilian'])
    expect(streakLength(progress, START)).toBe(1)
    expect(streakLength(studyDay(emptyProgress(), START, ['sicilian', 'ruy-lopez']), START)).toBe(0)
  })

  it('counts seven days when reviews stay at 80 percent and caught-up days keep the run', () => {
    const today = Date.UTC(2026, 0, 10, 18)
    const progress = keepStreak(emptyProgress(), 4, 10)
    expect(streakLength(progress, today)).toBe(7)

    const badToday = studyDay(keepStreak(emptyProgress(), 4, 9), today, ['sicilian', 'ruy-lopez'])
    expect(streakLength(badToday, today)).toBe(6)

    const skippedDueDay = clearAll(clearAll(emptyProgress(), Date.UTC(2026, 0, 10, 12)), Date.UTC(2026, 0, 13, 12))
    expect(streakLength(skippedDueDay, Date.UTC(2026, 0, 13, 12))).toBe(1)

    let four = emptyProgress()
    for (const opening of OPENINGS.filter((opening) => opening.id !== 'kings-indian')) {
      const drill = beginDrill(four, opening.id, today)
      if (!drill.card) throw new Error(`expected a card for ${opening.id}`)
      four = submitAnswer(drill, replyFor(opening.id, drill.card.prompt), today).progress
    }
    expect(streakLength(four, today)).toBe(0)
    expect(streakLength(emptyProgress(), today)).toBe(0)
  })

  it('stores the schedule on the guest and leaves a different guest unchanged', () => {
    const storage = memoryStorage()
    const player = loadOrCreatePlayer(storage, () => PLAYER_ID)
    const graded = submitAnswer(beginDrill(emptyProgress(), 'sicilian', START), 'c5', START)
    saveOpeningProgress(storage, player.id, graded.progress)

    expect(storage.items.has('user_id')).toBe(false)
    expect(loadOrCreatePlayer(storage, () => OTHER_ID).id).toBe(PLAYER_ID)
    expect(beginDrill(loadOpeningProgress(storage, player.id), 'sicilian', START).card).toBeNull()
    expect(beginDrill(loadOpeningProgress(storage, OTHER_ID), 'sicilian', START).card?.prompt).toBe('1. e4')
    expect(progressKey(storage)).toContain(PLAYER_ID)
  })

  it('drops a corrupt record and keeps a sibling card when one schedule is invalid', () => {
    const storage = memoryStorage()
    const player = loadOrCreatePlayer(storage, () => PLAYER_ID)
    saveOpeningProgress(storage, player.id, emptyProgress())
    const savedKey = progressKey(storage)
    storage.setItem(savedKey, '{')
    expect(beginDrill(loadOpeningProgress(storage, player.id), 'sicilian', START).card?.prompt).toBe('1. e4')

    let drill = submitAnswer(beginDrill(emptyProgress(), 'ruy-lopez', START), 'e4', START)
    drill = submitAnswer(drill, 'Nf3', START)
    saveOpeningProgress(storage, player.id, drill.progress)
    const key = progressKey(storage)
    const parsed = JSON.parse(storage.getItem(key)!) as {
      cards: Record<string, { box: number; dueAt: number | string }>
      days: Record<string, { correct: number; incorrect: number; openings: unknown[] }>
    }
    const ids = Object.keys(parsed.cards)
    parsed.cards[ids[1]].dueAt = 'tomorrow'
    parsed.days['2026-01-10'].correct = -1
    parsed.days['nope'] = { correct: 1, incorrect: 0, openings: ['sicilian', 4] }
    storage.setItem(key, JSON.stringify(parsed))

    const loaded = loadOpeningProgress(storage, player.id)
    expect(streakLength(loaded, START)).toBe(0)
    expect(beginDrill(loaded, 'ruy-lopez', START).card?.prompt).toBe('1. e4 e5')

    storage.setItem(key, '[]')
    expect(beginDrill(loadOpeningProgress(storage, player.id), 'ruy-lopez', START).card?.prompt).toBe('Your move')
  })
})
