import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

import { configPathOf, loadConfig } from '../../src/config/load.js'
import {
  FAKE_GH_ARGS,
  FAKE_GH_ENV,
  sampleFactoryOf,
  stopProcess,
  tempFolderOf,
  writeConfigOf,
  writeLaneOf,
} from './sample-factory.js'

const MAIN = fileURLToPath(new URL('../../src/terminal/main.js', import.meta.url))
const PROJECTS_HINT = 'Give the projects folder: npm run board -- --projects <dir>'
const LIVE_ROWS = 51
const LIVE_SIZE_IMPORT = `data:text/javascript,process.stdout.columns=200;process.stdout.rows=${LIVE_ROWS}`
const BOARD_TITLE = 'FACTORY BOARD'
const READY_MS = 15_000
const ESCAPE_CODE = /\x1b\[[0-9;?]*[A-Za-z]/g

function runMain(args, { nodeArgs = [], env = process.env } = {}) {
  return new Promise(resolve => {
    execFile(process.execPath, [...nodeArgs, MAIN, ...args], { env }, (error, stdout) => resolve({ code: error?.code ?? 0, stdout }))
  })
}

function plainTextOf(text) {
  return text.replace(ESCAPE_CODE, '')
}

function lastFrameOf(text) {
  const plain = plainTextOf(text)
  const start = plain.lastIndexOf(BOARD_TITLE)
  return start === -1 ? '' : plain.slice(start + BOARD_TITLE.length)
}

function isWholeFrameWith(frame, marker) {
  return frame.includes(marker) && frame.split('\n').length >= LIVE_ROWS
}

function liveFrameWith(child, marker) {
  return new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(() => reject(new Error(`no "${marker}" within ${READY_MS} ms, last frame: ${lastFrameOf(output)}`)), READY_MS)
    child.stdout.on('data', chunk => {
      output += chunk
      const frame = lastFrameOf(output)
      if (isWholeFrameWith(frame, marker)) {
        clearTimeout(timer)
        resolve(frame)
      }
    })
  })
}

function assertFrameShowsSetup(text) {
  const lines = text.split('\n')
  const prLine = lines.find(line => line.startsWith('  web') && line.includes('#12'))
  assert.equal(prLine?.slice(85, 95).trim(), 'Ana-2')
  assert.ok(lines.some(line => line.includes('Search route') && line.includes('merged #7')))
  assert.ok(lines.some(line => line.includes('Ana-1')))
}

test('main without a config prints the setup message and exits 1', async t => {
  const temp = await tempFolderOf(t)

  const { code, stdout } = await runMain(['--projects', temp])

  assert.equal(stdout, `No factory config at ${configPathOf(temp)}. Run npm run setup first.\n`)
  assert.equal(code, 1)
})

test('main without --projects prints how to give it and exits 1', async () => {
  const { code, stdout } = await runMain([])

  assert.equal(stdout, `${PROJECTS_HINT}\n`)
  assert.equal(code, 1)
})

test('--once draws one frame from a temp factory', async t => {
  const temp = await tempFolderOf(t)
  await writeConfigOf(temp)
  await writeLaneOf(temp, 'Worker-1', { state: 'busy', task: 'add the login page', now: 'make checks', lastSeen: Date.now() })

  const { code, stdout } = await runMain(['--projects', temp, '--once', '200x51'])

  assert.equal(code, 0)
  assert.equal(stdout.split('\n').slice(0, -1).length, 51)
  assert.ok(stdout.includes('Worker-1'))
  assert.ok(stdout.includes('add the login page'))
  assert.ok(!stdout.includes('\x1b'))
})

test("--once draws the config's workers and repos, and the sprint's repos", async t => {
  const folder = await sampleFactoryOf(t)

  const { code, stdout } = await runMain(['--projects', folder, '--once', '200x51'], { nodeArgs: FAKE_GH_ARGS, env: FAKE_GH_ENV })

  assert.equal(code, 0)
  assertFrameShowsSetup(stdout)
})

test("the live board draws the config's workers and repos, and the sprint's repos", async t => {
  const folder = await sampleFactoryOf(t)
  const child = spawn(process.execPath, [...FAKE_GH_ARGS, '--import', LIVE_SIZE_IMPORT, MAIN, '--projects', folder], { env: FAKE_GH_ENV })

  try {
    const frame = await liveFrameWith(child, 'merged #7')
    assertFrameShowsSetup(frame)
  } finally {
    await stopProcess(child)
  }
})

test('a wrong --once size prints its form and exits 1', async t => {
  const temp = await tempFolderOf(t)
  await writeConfigOf(temp)

  const { code, stdout } = await runMain(['--projects', temp, '--once', 'big'])

  assert.equal(stdout, 'Use --once <columns>x<rows>, e.g. --once 200x51\n')
  assert.equal(code, 1)
})

test('an invalid config prints each error and exits 1', async t => {
  const folder = await tempFolderOf(t)
  await writeConfigOf(folder, config => ({ ...config, workers: [], board: { ...config.board, port: 1 } }))
  const { errors } = await loadConfig(folder)

  assert.ok(errors.length >= 2)
  const { code, stdout } = await runMain(['--projects', folder])

  assert.equal(stdout, `${errors.join('\n')}\n`)
  assert.equal(code, 1)
})
