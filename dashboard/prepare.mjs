import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const revision = '7fb30dd25e8f18c0b43f09617918294c3b3300f2'
const expectedHash = '84c61fa6088db53759672b23f33c4da33468f2a3d728bcb77389386a0aff7cae'
const dashboard = import.meta.dirname
const destination = path.join(dashboard, '.upstream')
const stage = mkdtempSync(path.join(dashboard, '.prepare-'))
const source = path.join(stage, 'source')
const previous = path.join(stage, 'previous')
const archive = path.join(stage, 'upstream.tar.gz')
const cache = path.join(dashboard, '.cache', 'gowa-ui.tar.gz')
const cacheOnly = process.argv.includes('--cache-only')

function run(program, args, options = {}) {
  const result = spawnSync(program, args, { stdio: 'inherit', ...options })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${program} exited with status ${result.status}`)
}

try {
  const url = `https://codeload.github.com/aldinokemal/gowa-ui/tar.gz/${revision}`
  let data
  if (existsSync(cache)) {
    data = readFileSync(cache)
  } else {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
    if (!response.ok) throw new Error(`Could not fetch the dashboard source (HTTP ${response.status})`)
    data = Buffer.from(await response.arrayBuffer())
  }
  if (createHash('sha256').update(data).digest('hex') !== expectedHash) {
    throw new Error('Dashboard source archive checksum differs from the pinned revision')
  }
  if (cacheOnly) {
    mkdirSync(path.dirname(cache), { recursive: true })
    if (!existsSync(cache)) writeFileSync(cache, data)
    console.log(`Verified dashboard source archive at ${cache}`)
  } else {
    prepareSource(data)
  }
} finally {
  if (!existsSync(previous) || existsSync(destination)) rmSync(stage, { recursive: true, force: true })
}

function prepareSource(data) {
  writeFileSync(archive, data)
  mkdirSync(source)
  run('tar', ['-xf', archive, '--strip-components=1', '-C', source])
  const normalizedPatch = path.join(stage, 'upstream.patch')
  writeFileSync(normalizedPatch, readFileSync(path.join(dashboard, 'upstream.patch'), 'utf8').replace(/\r\n/g, '\n'))
  run('git', ['apply', normalizedPatch], {
    cwd: source,
    env: { ...process.env, GIT_CEILING_DIRECTORIES: stage },
  })
  cpSync(path.join(dashboard, 'overlay'), source, { recursive: true })

  if (existsSync(destination)) renameSync(destination, previous)
  try {
    renameSync(source, destination)
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, destination)
    throw error
  }
  console.log(`Prepared gowa-ui source at ${destination}`)
}
