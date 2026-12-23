import assert from 'node:assert/strict'
import { button, checkStart, reset, square, status } from './board.mjs'

export async function play(page, moves) {
  for (const move of moves.split(' ')) {
    await square(page, move.slice(0, 2)).click()
    await square(page, move.slice(2)).click()
  }
}

async function newGame(page) {
  await reset(page).click()
  await button(page.getByRole('dialog'), 'Reset Game').click()
  await checkStart(page)
}

async function snapshot(page) {
  // Capture the board and its move list in the same render.
  const state = await page.evaluate(() => {
    const labels = selector => Array.from(document.querySelectorAll(selector), el => el.getAttribute('aria-label'))
    return { tiles: labels('[data-square]').sort(), history: labels('.history-row') }
  })
  assert.equal(state.tiles.length, 64)
  return state
}

async function checkHistory(page, before, turn, afterStatus) {
  const after = await snapshot(page)
  await button(page, 'Undo move').click()
  await status(page, turn)
  assert.deepEqual(await snapshot(page), before)
  await button(page, 'Redo move').click()
  await status(page, afterStatus)
  assert.deepEqual(await snapshot(page), after)
}

export async function specialMoves(page) {
  await play(page, 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 e1g1')
  for (const name of ['g1 white king', 'f1 white rook', 'e1 empty', 'h1 empty', 'Move 7: O-O, e1 to g1']) {
    await button(page, name).waitFor()
  }
  await status(page, 'Black to move')
  await newGame(page)

  await play(page, 'e2e4 a7a6 e4e5 d7d5')
  const before = await snapshot(page)
  await play(page, 'e5d6')
  for (const name of ['d6 white pawn', 'd5 empty', 'e5 empty', 'Move 5: exd6 e.p., e5 to d6']) {
    await button(page, name).waitFor()
  }
  await status(page, 'Black to move')
  await checkHistory(page, before, 'White to move', 'Black to move')
  await newGame(page)

  await play(page, 'a2a4 h7h5 a4a5 h5h4 a5a6 h4h3 a6b7 h3g2 b7a8')
  await button(page.getByRole('dialog'), 'White Knight').click()
  for (const name of ['b7 empty', 'a8 white knight', 'Move 9: bxa8=N, b7 to a8']) {
    await button(page, name).waitFor()
  }
  await status(page, 'Black to move')
}

// Observe the bundled worker. During reset only, hold completion so a fast
// machine cannot finish the move between the reset click and confirmation.
function observeWorker(page, holdCompletion = false) {
  return page.addInitScript(hold => {
    window.searchEvents = []
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options)
        if (!new URL(url, location.href).pathname.includes('/aiWorker-')) return
        window.searchEvents.push('created')
        this.addEventListener('message', event => {
          const { type, progress } = event.data
          window.searchEvents.push(progress?.source ?? type)
          if (hold && type === 'done') {
            event.stopImmediatePropagation()
            window.releaseCompletion = () => {
              hold = false
              this.dispatchEvent(new MessageEvent('message', { data: event.data }))
            }
          }
        })
      }
      terminate() {
        window.searchEvents.push('terminated')
        super.terminate()
      }
    }
  }, holdCompletion)
}

async function vsComputer(page, side, depth) {
  await button(page, 'Toggle game mode').click()
  await page.getByLabel('AI Difficulty').selectOption(depth)
  if (side === 'white') await page.getByLabel('AI Side').selectOption(side)
}

async function playToMate(page, side, moves, ending) {
  await vsComputer(page, side, '1')
  const turn = side === 'white' ? 'Black to move' : 'White to move'
  const win = side === 'white' ? 'Checkmate — White wins!' : 'Checkmate — Black wins!'
  let before
  for (const move of moves) {
    await status(page, turn)
    before = await snapshot(page)
    await play(page, move)
    // Wait for the reply, even if the status returns to the same player.
    await page.locator('.history-row').nth(before.history.length + 1).waitFor()
  }
  await status(page, win)
  await button(page, ending).waitFor()
  const events = await page.evaluate(() => window.searchEvents)
  assert.ok(events.includes('book') && events.includes('search'), JSON.stringify(events))
  assert.equal(events.filter(type => type === 'done').length, moves.length + Number(side === 'white'))
  await checkHistory(page, before, turn, win)
}

export async function aiAsWhite(page) {
  await playToMate(page, 'white', ['f7f6', 'g7g5'], 'Move 5: Qh5#, d1 to h5')
}
export async function aiAsBlack(page) {
  await playToMate(page, 'black', ['e2e4', 'g1e2', 'f2f3', 'c2c4', 'b2b4', 'h2h4'], 'Move 12: Nd3#, b4 to d3')
}
aiAsWhite.prepare = aiAsBlack.prepare = page => observeWorker(page)

export async function resetDuringSearch(page) {
  const before = await snapshot(page)
  await vsComputer(page, 'black', '6')
  await play(page, 'a2a3')
  await status(page, 'AI is thinking')
  await page.waitForFunction(() => window.searchEvents.includes('search'))
  await reset(page).click()
  await page.waitForFunction(() => !!window.releaseCompletion)
  await status(page, 'AI is thinking')
  await button(page.getByRole('dialog'), 'Reset Game').click()
  await checkStart(page)
  await page.waitForFunction(() => window.searchEvents.includes('terminated'))
  await page.evaluate(() => {
    window.releaseCompletion()
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
  await checkStart(page)
  assert.deepEqual(await snapshot(page), before)
  await play(page, 'd2d4')
  await status(page, 'Black to move')
  assert.deepEqual((await snapshot(page)).history, ['Move 1: d4, d2 to d4'])
}
resetDuringSearch.prepare = page => observeWorker(page, true)
