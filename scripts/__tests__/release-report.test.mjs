// @vitest-environment node
import { expect, it } from 'vitest'
import { axeReview, checkBuildOutput, checkCandidate, browserResults, endgameResults, releaseReport } from '../qa/release-report.mjs'

const sha = 'a'.repeat(40)
const candidate = {
  sha, expectedSha: sha, version: '1.0.0', expectedVersion: '1.0.0',
  lock: { version: '1.0.0', packages: { '': { version: '1.0.0' } } },
  changelog: '## Neizdano\n\n## 1.0.0 – kandidat za izdajo\n\n- Local play\n\n## 0.1.0\n- Older notes',
}

it('validates the exact candidate and rejects mismatched or empty release notes', () => {
  expect(() => checkCandidate(candidate)).not.toThrow()
  for (const change of [
    { expectedSha: sha.slice(0, 7) }, { expectedSha: 'b'.repeat(40) }, { expectedVersion: '1.0.1' },
    { lock: { ...candidate.lock, version: '0.1.0' } },
    { lock: { ...candidate.lock, packages: { '': { version: '0.1.0' } } } },
    { changelog: '## 1.0.01\n- unrelated' }, { changelog: '## 1.0.0\n\n## Older\n- old' },
    { dirty: true },
  ]) expect(() => checkCandidate({ ...candidate, ...change })).toThrow()
})

const browsers = ['chrome', 'firefox', 'webkit']
const scenarios = ['keyboardGame', 'keyboardMate', 'promotionAtHighZoom', 'scholarsMate',
  'specialMoves', 'aiAsWhite', 'aiAsBlack', 'resetDuringSearch', 'accessibility']
const log = [
  ...browsers.flatMap(name => scenarios.map(s => 'PASS ' + name + ' 1.0 ' + s)),
  'PASS chrome 1.0 emulated Pixel 7 touchGame', 'PASS webkit 1.0 emulated iPhone 13 touchGame',
].join('\n')

it('requires every browser, worker and touch case without certifying physical devices', () => {
  expect(browserResults(log, browsers)).toHaveLength(29)
  for (const name of ['aiAsBlack', 'accessibility', 'keyboardMate', 'touchGame']) {
    expect(() => browserResults(log.replace(name, 'duplicate'), browsers)).toThrow()
  }
  expect(() => browserResults(log.replaceAll('chrome', 'chromium'), browsers)).toThrow()
})

const games = ['queen', 'rook'].flatMap(piece => [
  { piece, depth: 3, deadlineMs: 5000 }, { piece, depth: 2, moveTimeMs: 1200 },
  { piece, depth: 3, moveTimeMs: 1200 },
]).concat({ piece: 'rook', depth: 3, moveTimeMs: 1200, defense: 'longest' })
const results = games.map(g => 'ENDGAME_RESULT=' + JSON.stringify({
  ...g, win: 100, draw: 0, loss: 0, totalPlies: 1234, longestWin: 25,
})).join('\n') + '\nKRK_VERIFIED={"attacks":175168,"defenses":223944}'

it('rejects missing, duplicate or drawn groups and incomplete placement checks', () => {
  expect(endgameResults(results)).toHaveLength(7)
  for (const bad of [results.replace('100', '99'), results.replace('175168', '1'),
    results.replace(',"defense":"longest"', ''), results.slice(results.indexOf('\n'))]) {
    expect(() => endgameResults(bad)).toThrow()
  }
})

it('keeps physical hardware, actual speech and publication open after automated success', () => {
  const report = releaseReport({
    sha, version: '1.0.0', platform: 'linux', browsers: browserResults(log, browsers),
    games: endgameResults(results), hashes: ['123  dist/index.html'],
  })
  for (const text of [sha, '1.0.0', 'dist/index.html', 'VoiceOver', 'NVDA', 'Safari', 'Android',
    '#70', '#71', '#72', '#76', '#77', 'aiAsWhite', '700', '399,112']) expect(report).toContain(text)
  expect(report).not.toContain('undefined')
})

it('separates a synthetic PR merge from a tested branch push and publication', () => {
  const head = 'b'.repeat(40)
  const input = {
    sha, version: '1.0.0', platform: 'linux', browsers: browserResults(log, browsers),
    games: endgameResults(results), hashes: [], runUrl: 'https://example.test/ci',
  }
  const pr = releaseReport({ ...input, event: 'pull_request', prHead: head })
  expect(pr).toContain('synthetic merge')
  expect(pr).toContain(head)
  expect(pr).toContain(sha)
  expect(pr.split('## Remaining evidence')[0]).not.toContain('#77')
  expect(() => releaseReport({ ...input, event: 'pull_request' })).toThrow()
  expect(() => releaseReport({ ...input, event: 'pull_request', prHead: '' })).toThrow()
  const push = releaseReport({ ...input, event: 'push', prHead: '' })
  expect(push).toContain('push')
  expect(push).not.toContain('synthetic merge')
  expect(push).not.toContain(head)
})

it('flags build diagnostics even when Vite exits successfully', () => {
  expect(() => checkBuildOutput('✓ built in 1.53s\n', '')).not.toThrow()
  expect(() => checkBuildOutput('WARNING: stale output', '')).toThrow()
  expect(() => checkBuildOutput('\x1b[33mWARN\x1b[0m stale output', '')).toThrow()
  expect(() => checkBuildOutput('dist/assets/warning-icon.svg 1 kB\n0 warnings', '')).not.toThrow()
  expect(() => checkBuildOutput('', 'Browserslist: old data')).toThrow()
  expect(() => checkBuildOutput('', '(!) Some chunks are larger than 500 kB')).toThrow()
})

it('rejects unlabelled Vite diagnostics on stderr', () => {
  expect(() => checkBuildOutput('built', '[plugin:x] missing data')).toThrow()
  expect(() => checkBuildOutput('built', "image didn't resolve at build time")).toThrow()
})

it('preserves the browser, affected selector and reason for undecided axe checks', () => {
  const rows = axeReview('PASS chrome 1.0 accessibility\nAXE_REVIEW chrome 1.0 initial board color-contrast .hero overlapping background\n')
  expect(rows).toEqual(['chrome 1.0 initial board color-contrast .hero overlapping background'])
  const report = releaseReport({
    sha, version: '1.0.0', platform: 'linux', browsers: browserResults(log, browsers),
    games: endgameResults(results), hashes: [], incomplete: rows,
  })
  expect(report).toContain('Manual axe review needed for ' + rows[0])
  expect(report.split('## Remaining evidence')[0]).not.toContain('Manual axe review')
})
