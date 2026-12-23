// @vitest-environment node
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('keeps the development default and lockfile aligned with supported Node.js releases', () => {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
  const supported = manifest.engines?.node

  expect(supported).toBe('24.x || 26.x')
  expect(lock.packages[''].engines?.node).toBe(supported)
  expect(readFileSync('.nvmrc', 'utf8').trim()).toBe('26')
})
