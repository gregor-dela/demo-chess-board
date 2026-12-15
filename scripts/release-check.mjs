import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { arch, platform, release } from 'node:os'
import { browserResults, checkCandidate, endgameResults, releaseReport } from './qa/release-report.mjs'

const output = 'qa-results.local/readiness.md'
mkdirSync('qa-results.local', { recursive: true })
// Invalidate the previous run even if a command fails or is interrupted.
writeFileSync(output, '# Release verification incomplete\n')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const read = file => readFileSync(file, 'utf8')
const sha = git('rev-parse', 'HEAD')
const version = JSON.parse(read('package.json')).version
const { RELEASE_SHA, RELEASE_VERSION, GITHUB_STEP_SUMMARY, GITHUB_SERVER_URL,
  GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env

function verifyCheckout() {
  checkCandidate({
    sha, expectedSha: RELEASE_SHA, version, expectedVersion: RELEASE_VERSION,
    lock: JSON.parse(read('package-lock.json')), changelog: read('CHANGELOG.md'),
    dirty: git('rev-parse', 'HEAD') !== sha || Boolean(git('status', '--porcelain')),
  })
}

function run(...args) {
  console.log('Running', ...args)
  try {
    const log = execFileSync(process.execPath, args, {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 8 * 1024 * 1024,
    })
    process.stdout.write(log)
    return log
  } catch (error) {
    if (error.stdout) process.stdout.write(error.stdout)
    throw error
  }
}

function checksums() {
  return readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => {
      const file = entry.parentPath + '/' + entry.name
      return createHash('sha256').update(readFileSync(file)).digest('hex') + '  ' + file
    }).sort()
}

const [engine = 'chromium', ...extra] = process.argv.slice(2)
assert.ok(['chrome', 'chromium'].includes(engine) && !extra.length, 'Use npm run qa:release -- chrome or chromium')
const matrix = [engine, 'firefox', 'webkit']
verifyCheckout()
run('scripts/changelog.mjs', 'check')
run(process.env.npm_execpath, 'run', 'build')
const hashes = checksums()
const browsers = browserResults(run('scripts/browser-smoke.mjs', ...matrix), matrix)
const games = endgameResults(run(process.env.npm_execpath, 'run', 'test:endgames'))
verifyCheckout()
assert.deepEqual(checksums(), hashes, 'Production files changed during verification')
const report = releaseReport({
  sha, version, platform: [platform(), release(), arch()].join(' '), browsers, games, hashes,
  runUrl: GITHUB_RUN_ID ? GITHUB_SERVER_URL + '/' + GITHUB_REPOSITORY + '/actions/runs/' + GITHUB_RUN_ID : null,
})
writeFileSync(output, report)
if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, report)
console.log('Saved', output)
