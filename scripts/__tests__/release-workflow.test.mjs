// @vitest-environment node
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const workflow = readFileSync('.github/workflows/ci.yml', 'utf8')

it('runs on pushes to release branches and identifies the original PR head', () => {
  expect(workflow).toMatch(/push:\s+branches: \[ main, 'release\/\*\*' \]/)
  expect(workflow).toContain('PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}')
})

it('checks changelog history before ordinary main PRs merge', () => {
  const build = workflow.split('  release-qa:')[0]
  expect(build).toContain('fetch-depth: 0')
  expect(build).toContain('npm run changelog:check')
})
