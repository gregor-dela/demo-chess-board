import assert from 'node:assert/strict'
import { stripVTControlCharacters } from 'node:util'

export function checkBuildOutput(stdout, stderr) {
  assert.equal(stripVTControlCharacters(stderr).trim(), '', 'Unexpected build diagnostics on stderr')
  const log = stripVTControlCharacters(stdout)
  const warning = log.split(/\r?\n/).find(line => /(?:^|\s|\[)warn(?:ing)?\b|Browserslist:|\(!\)/i.test(line))
  assert.ok(!warning, 'Production build warning: ' + warning)
}

export function axeReview(log) {
  const prefix = 'AXE_REVIEW '
  return log.split(/\r?\n/).filter(row => row.startsWith(prefix)).map(row => row.slice(prefix.length))
}

export function checkCandidate({ sha, expectedSha, version, expectedVersion, lock, changelog, dirty }) {
  assert.match(sha, /^[0-9a-f]{40}$/)
  if (expectedSha !== undefined) assert.equal(sha, expectedSha, 'Expected a different release commit')
  assert.ok(!dirty, 'Use a clean checkout before recording release evidence')
  assert.match(version, /^\d+\.\d+\.\d+$/)
  if (expectedVersion !== undefined) assert.equal(version, expectedVersion, 'Wrong release version')
  assert.equal(lock.version, version)
  assert.equal(lock.packages[''].version, version)
  const sections = changelog.split(/^## /m).slice(1)
  const release = sections.find(section => section.split(/\s/)[0] === version)
  assert.ok(release?.split('\n').slice(1).join('\n').trim(), 'Missing release notes for ' + version)
}

// Require complete coverage even if a test is accidentally skipped or filtered out.
export function browserResults(log, browsers) {
  const passed = log.split(/\r?\n/).filter(line => line.startsWith('PASS ')).map(line => line.slice(5))
  const desktop = ['keyboardGame', 'keyboardMate', 'promotionAtHighZoom', 'scholarsMate',
    'specialMoves', 'aiAsWhite', 'aiAsBlack', 'resetDuringSearch', 'accessibility']
  for (const browser of browsers) {
    const rows = passed.filter(row => row.startsWith(browser + ' '))
    const expected = [...desktop]
    if (browser !== 'firefox') {
      const device = browser === 'webkit' ? 'iPhone 13' : 'Pixel 7'
      expected.push('emulated ' + device + ' touchGame')
    }
    const names = rows.map(row => row.split(' ').slice(2).join(' '))
    assert.deepEqual(names.sort(), expected.sort(), 'Incomplete browser results for ' + browser)
  }
  return passed
}

export function endgameResults(log) {
  const records = prefix => log.split(/\r?\n/).filter(line => line.startsWith(prefix))
    .map(line => JSON.parse(line.slice(prefix.length)))
  const games = records('ENDGAME_RESULT=')
  const expected = new Set(['queen direct 3', 'queen iterative 2', 'queen iterative 3',
    'rook direct 3', 'rook iterative 2', 'rook iterative 3', 'rook longest 3'])
  for (const g of games) {
    const method = g.defense ?? ('deadlineMs' in g ? 'direct' : 'iterative')
    const key = [g.piece, method, g.depth].join(' ')
    assert.ok(expected.delete(key), 'Unexpected or duplicate group ' + key)
    assert.deepEqual([g.win, g.draw, g.loss], [100, 0, 0], key)
  }
  assert.equal(expected.size, 0, 'Missing groups ' + [...expected].join(', '))
  assert.deepEqual(records('KRK_VERIFIED='), [{ attacks: 175168, defenses: 223944 }])
  return games
}

export function releaseReport({ sha, version, platform, browsers, games, hashes, runUrl, event, prHead, incomplete = [] }) {
  if (event === 'pull_request') assert.match(prHead, /^[0-9a-f]{40}$/)
  const url = 'https://github.com/gregor-dela/demo-chess-board'
  const lines = [
    '# Release verification for v' + version,
    '',
    'Tested commit [`' + sha + '`](' + url + '/commit/' + sha + ') on ' + platform + ' with Node.js ' + process.version + '.',
    event === 'pull_request'
      ? 'GitHub pull_request synthetic merge. PR head [`' + prHead + '`](' + url + '/commit/' + prHead + '). Verify the target branch after merging.'
      : 'This was a ' + (event || 'local') + ' run.',
    runUrl ? '[CI run and build checks](' + runUrl + ')' : 'Local run. Confirm both Node.js CI jobs separately.',
    '',
    '## Automated results',
    '',
    'Version, lockfile and changelog checks passed (#74). Build stderr was empty and no warning patterns appeared on stdout (#73).',
    'The engine uses a local distance table for rook endings without castling rights and regular search for queens.',
    'The endgame suite won 700 games and checked 399,112 rook positions without castling rights (#68).',
    '',
    '| Ending | Search | Depth | Wins | Draws | Losses | Longest win in plies |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
  ]
  for (const g of games) {
    const mode = g.defense === 'longest' ? 'Iterative, longest defense' : g.deadlineMs ? 'Direct' : 'Iterative'
    lines.push('| ' + [g.piece, mode, g.depth, g.win, g.draw, g.loss, g.longestWin].join(' | ') + ' |')
  }
  lines.push('', '### Browser, gameplay and accessibility passes (#70, #71, #72)', '',
    'The narrow viewport test checks Unicode and SVG promotion controls. See #69 for the separate piece selector checks.',
    'The AI scenarios use the production worker. The accessibility scan covers four UI states.', '',
    ...browsers.map(row => '- ' + row),
    '', '## Remaining evidence for #76', '',
    ...incomplete.map(row => '- Manual axe review needed for ' + row),
    '- #70 Record actual desktop Safari, iOS Safari and Android Chrome versions, touch and rotation.',
    '- #72 Record the words spoken by VoiceOver or NVDA for turns, check and mate. Confirm dialog focus with the reader enabled.',
    '- #76 Link the CI jobs, remaining device evidence, blockers and approved deferrals on #67.',
    '- #77 Verify the approved SHA again before tagging. This run does not publish or authorize a release.',
    '', '## Production files (SHA-256)', '', '```text', ...hashes, '```', '')
  return lines.join('\n').replace(/#(6[7-9]|7[0-7])\b/g, (ref, n) => '[' + ref + '](' + url + '/issues/' + n + ')')
}
