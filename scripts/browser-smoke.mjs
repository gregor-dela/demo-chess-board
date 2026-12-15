import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { chromium, devices, firefox, webkit } from 'playwright'
import { preview } from 'vite'

const engines = {
  chrome: () => chromium.launch({ channel: 'chrome' }),
  chromium: () => chromium.launch(),
  firefox: () => firefox.launch(),
  webkit: () => webkit.launch(),
}

const button = (root, name) => root.getByRole('button', { name, exact: true })
const board = page => page.getByRole('group', { name: 'Chess board' })
const square = (page, id) => board(page).locator(`[data-square="${id}"]`)
const reset = page => button(page, 'Reset game')

async function checkLayout(page) {
  const tiles = board(page).getByRole('button')
  await tiles.first().waitFor()
  assert.equal(await tiles.count(), 64)
  const { width, height } = await board(page).boundingBox()
  // The grid's two 1px borders can be included in only one dimension on mobile.
  assert.ok(width >= 8 * 24 && Math.abs(width - height) <= 2, `Unexpected board size: ${width} × ${height}`)
  for (const control of ['Flip board', 'Toggle game mode', 'Undo move', 'Redo move', 'Reset game']) {
    await button(page, control).waitFor()
  }
  await page.getByRole('combobox', { name: 'Board theme' }).waitFor()
  const clipped = await page.locator('main :is(button, select, [role=button])').evaluateAll(elements =>
    elements.filter(element => {
      const rect = element.getBoundingClientRect()
      return !rect.width || !rect.height || rect.left < -1 || rect.right > innerWidth + 1
    }).map(element => element.getAttribute('aria-label') || element.innerText))
  assert.deepEqual(clipped, [])
}

async function status(page, ...messages) {
  const region = page.getByRole('region', { name: 'Game status' }).getByRole('status')
  assert.equal(await region.getAttribute('aria-live'), 'polite')
  assert.equal(await region.getAttribute('aria-atomic'), 'true')
  for (const text of messages) await region.getByText(text, { exact: true }).waitFor()
}

async function checkStart(page) {
  await status(page, 'White to move')
  await button(page, 'e2 white pawn').waitFor()
  await page.getByText('No moves yet').waitFor()
}

async function focused(locator) {
  await locator.and(locator.page().locator(':focus')).waitFor()
}

async function tabTo(page, target, key = 'Tab') {
  for (let count = 0; count < 20; count++) {
    await page.keyboard.press(key)
    if (await target.evaluate(el => el === document.activeElement)) return
  }
  assert.fail(`${key} did not reach ${target}`)
}

async function playKeys(page, moves) {
  for (const move of moves.split(' ')) {
    const from = move.slice(0, 2)
    const to = move.slice(2)
    for (const target of [from, to]) {
      const current = await page.locator(':focus').getAttribute('data-square')
      assert.ok(current, 'Expected keyboard focus on a board square')
      const dx = target.charCodeAt(0) - current.charCodeAt(0)
      const dy = Number(target[1]) - Number(current[1])
      for (let i = 0; i < Math.abs(dx); i++) await page.keyboard.press(dx > 0 ? 'ArrowRight' : 'ArrowLeft')
      for (let i = 0; i < Math.abs(dy); i++) await page.keyboard.press(dy > 0 ? 'ArrowUp' : 'ArrowDown')
      await focused(square(page, target))
      await page.keyboard.press(target === from ? 'Enter' : 'Space')
    }
  }
}

async function keyboardGame(page) {
  await tabTo(page, square(page, 'a8'))
  await playKeys(page, 'e2e4')
  await status(page, 'Black to move')
  await playKeys(page, 'd7d5 f1b5')
  await status(page, 'Black to move', 'King in check.')
  await button(page, 'Move 3: Bb5+, f1 to b5').waitFor()

  await tabTo(page, reset(page))
  const dialog = page.getByRole('dialog', { name: 'Reset Game?' })
  await page.keyboard.press('Enter')
  await focused(button(dialog, 'Reset Game'))
  await page.keyboard.press('Tab')
  await focused(button(dialog, 'Cancel'))
  await page.keyboard.press('Shift+Tab')
  await focused(button(dialog, 'Reset Game'))
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await focused(reset(page))
  await status(page, 'King in check.')
  await page.keyboard.press('Enter')
  await focused(button(dialog, 'Reset Game'))
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
  await focused(reset(page))
  await checkStart(page)

  await tabTo(page, square(page, 'b5'), 'Shift+Tab')
  await playKeys(page, 'a2a4 h7h5 a4a5 h5h4 a5a6 h4h3 a6b7 h3g2 b7a8')
  const promotion = page.getByRole('dialog', { name: 'Promote Pawn' })
  await focused(button(promotion, 'White Queen'))
  await page.keyboard.press('Shift+Tab')
  await focused(button(promotion, 'Confirm queen'))
  await page.keyboard.press('Tab')
  await focused(button(promotion, 'White Queen'))
  await page.keyboard.press('Escape')
  await promotion.waitFor({ state: 'hidden' })
  await focused(button(page, 'a8 black rook'))
  await button(page, 'b7 white pawn').waitFor()
  await playKeys(page, 'b7a8')
  await focused(button(promotion, 'White Queen'))
  await page.keyboard.press('ArrowRight')
  await focused(button(promotion, 'White Rook'))
  await tabTo(page, button(promotion, 'Confirm rook'))
  await page.keyboard.press('Enter')
  await promotion.waitFor({ state: 'hidden' })
  await focused(button(page, 'a8 white rook'))
  await playKeys(page, 'b8c6')
  await button(page, 'c6 black knight').waitFor()
}

async function promotionAtHighZoom(page) {
  // Equivalent layout to a 1280 × 960 window at 400% browser zoom.
  await page.setViewportSize({ width: 320, height: 240 })
  for (const pieceSet of ['unicode', 'svg']) {
    await page.getByRole('combobox', { name: 'Piece set' }).selectOption(pieceSet)
    if (pieceSet === 'unicode') {
      for (const id of 'a2 a4 h7 h5 a4 a5 h5 h4 a5 a6 h4 h3 a6 b7 h3 g2'.split(' ')) {
        await square(page, id).click()
      }
    }
    await square(page, 'b7').click()
    await square(page, 'a8').click()
    const dialog = page.getByRole('dialog', { name: 'Promote Pawn' })
    await focused(button(dialog, 'White Queen'))
    for (const name of ['Confirm queen', 'Cancel']) {
      await page.keyboard.press('Shift+Tab')
      const control = button(dialog, name)
      await focused(control)
      const rect = await control.boundingBox()
      assert.ok(rect.y >= 0 && rect.y + rect.height <= 240, `${pieceSet} ${name} clipped at y=${rect.y}`)
    }
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
  }
}

async function scholarsMate(page) {
  // Play the #58 lesson from the normal starting position.
  await square(page, 'e2').locator('[draggable=true]').dragTo(square(page, 'e4'), { steps: 8 })
  await button(page, 'e4 white pawn').waitFor()
  for (const id of 'e7 e5 f1 c4 b8 c6 d1 h5 g8 f6 h5 f7'.split(' ')) {
    await square(page, id).click()
  }
  await status(page, 'Checkmate — White wins!')
  await button(page, 'Move 7: Qxf7#, h5 to f7').waitFor()
  await reset(page).click()
  await button(page.getByRole('dialog'), 'Reset Game').click()
  await checkStart(page)
}

async function touchGame(page) {
  const { width, height } = page.viewportSize()
  await square(page, 'e2').tap()
  await square(page, 'e4').tap()
  await status(page, 'Black to move')
  await page.setViewportSize({ width: height, height: width })
  await checkLayout(page)
  await button(page, 'e4 white pawn').waitFor()
  await square(page, 'e7').tap()
  await square(page, 'e5').tap()
  await status(page, 'White to move')
  await page.setViewportSize({ width, height })
  await checkLayout(page)
  await button(page, 'e5 black pawn').waitFor()
  await button(page, 'Undo move').tap()
  await button(page, 'e7 black pawn').waitFor()
  await button(page, 'Redo move').tap()
  await button(page, 'e5 black pawn').waitFor()
  await reset(page).tap()
  await button(page.getByRole('dialog'), 'Reset Game').tap()
  await checkStart(page)
}

async function run(browser, url, profile, options, scenario) {
  const page = await browser.newPage(options)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(30000)
  try {
    await page.goto(url)
    await checkLayout(page)
    await checkStart(page)
    await scenario(page)
    assert.deepEqual(errors, [])
    console.log(`PASS ${profile} ${scenario.name}`)
  } catch (error) {
    console.error(`FAIL ${profile} ${scenario.name}`, error, errors)
    process.exitCode = 1
  } finally {
    await page.close()
  }
}

const selected = process.argv.length > 2 ? process.argv.slice(2) : ['chromium', 'firefox', 'webkit']
for (const name of selected) assert.ok(Object.hasOwn(engines, name), `Unknown browser: ${name}`)
await access('dist/index.html')
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } })
try {
  const url = server.resolvedUrls.local[0]
  console.log(`Previewing dist at ${url}`)
  for (const name of selected) {
    let browser
    try {
      browser = await engines[name]()
      const label = `${name} ${browser.version()}`
      const desktop = { viewport: { width: 1366, height: 900 } }
      await run(browser, url, label, desktop, keyboardGame)
      await run(browser, url, label, desktop, promotionAtHighZoom)
      await run(browser, url, label, desktop, scholarsMate)
      if (name !== 'firefox') {
        const device = name === 'webkit' ? 'iPhone 13' : 'Pixel 7'
        await run(browser, url, `${label} emulated ${device}`, devices[device], touchGame)
      }
    } catch (error) {
      console.error(`FAIL ${name}`, error)
      process.exitCode = 1
    } finally {
      await browser?.close()
    }
  }
} finally {
  await server.close()
}
