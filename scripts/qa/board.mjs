import assert from 'node:assert/strict'

export const button = (root, name) => root.getByRole('button', { name, exact: true })
export const board = page => page.getByRole('group', { name: 'Chess board' })
export const square = (page, id) => board(page).locator(`[data-square="${id}"]`)
export const reset = page => button(page, 'Reset game')

export async function status(page, ...messages) {
  const region = page.getByRole('region', { name: 'Game status' }).getByRole('status')
  assert.equal(await region.getAttribute('aria-live'), 'polite')
  assert.equal(await region.getAttribute('aria-atomic'), 'true')
  for (const text of messages) await region.getByText(text, { exact: true }).waitFor()
}

export async function checkStart(page) {
  await status(page, 'White to move')
  await button(page, 'e2 white pawn').waitFor()
  await page.getByText('No moves yet').waitFor()
}

export async function focused(locator) {
  await locator.and(locator.page().locator(':focus')).waitFor()
}

export async function tabTo(page, target, key = 'Tab') {
  for (let count = 0; count < 20; count++) {
    await page.keyboard.press(key)
    if (await target.evaluate(el => el === document.activeElement)) return
  }
  assert.fail(`${key} did not reach ${target}`)
}

export async function playKeys(page, moves) {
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
