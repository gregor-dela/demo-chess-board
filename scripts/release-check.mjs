import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { arch, platform, release } from 'node:os'
import { browserResults, checkBuildOutput, checkCandidate, endgameResults, releaseReport } from './qa/release-report.mjs'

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

async function run(...args) {
  console.log('Running', ...args)
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  const log = { stdout: '', stderr: '' }
  for (const stream of ['stdout', 'stderr']) {
    child[stream].setEncoding('utf8').on('data', chunk => {
      process[stream].write(chunk)
      log[stream] += chunk
    })
  }
  const [code, signal] = await once(child, 'close')
  assert.equal(code, 0, args.join(' ') + ' failed (' + (signal ?? code) + ')')
  return log
}

function checksums() {
  return readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => {
      const file = entry.parentPath + '/' + entry.name
      return createHash('sha256').update(readFileSync(file)).digest('hex') + '  ' + file
    }).sort()
}

async function verifyRelease() {
  const [engine = 'chromium', ...extra] = process.argv.slice(2)
  assert.ok(['chrome', 'chromium'].includes(engine) && !extra.length, 'Use npm run qa:release -- chrome or chromium')
  const matrix = [engine, 'firefox', 'webkit']
  const npm = process.env.npm_execpath
  assert.ok(npm, 'Start with npm run qa:release')
  verifyCheckout()
  await run('scripts/changelog.mjs', 'check')
  const build = await run(npm, 'run', 'build')
  checkBuildOutput(build.stdout, build.stderr)
  const hashes = checksums()
  const smoke = await run('scripts/browser-smoke.mjs', ...matrix)
  const browsers = browserResults(smoke.stdout, matrix)
  const incomplete = smoke.stdout.split(/\r?\n/).filter(row => row.startsWith('AXE_REVIEW ')).map(row => row.slice(11))
  const benchmark = await run(npm, 'run', 'test:endgames')
  const games = endgameResults(benchmark.stdout)
  verifyCheckout()
  assert.deepEqual(checksums(), hashes, 'Production files changed during verification')
  return releaseReport({
    sha, version, platform: [platform(), release(), arch()].join(' '), browsers, games, hashes, incomplete,
    event: process.env.GITHUB_EVENT_NAME, prHead: process.env.PR_HEAD_SHA,
    runUrl: GITHUB_RUN_ID ? GITHUB_SERVER_URL + '/' + GITHUB_REPOSITORY + '/actions/runs/' + GITHUB_RUN_ID : null,
  })
}

try {
  const report = await verifyRelease()
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, report)
  writeFileSync(output, report)
  console.log('Saved', output)
} catch (error) {
  if (GITHUB_STEP_SUMMARY) {
    appendFileSync(GITHUB_STEP_SUMMARY, 'Release verification failed for `' + sha + '`. See the job log.\n')
  }
  throw error
}
