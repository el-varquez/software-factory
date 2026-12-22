import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

import { configPathOf, loadConfig } from '../../src/config/load.js'
import { openerOf } from '../../src/board/main.js'
import {
  FAKE_GH_ARGS,
  FAKE_GH_ENV,
  LANES,
  WORKERS,
  sampleFactoryOf,
  stopProcess,
  tempFolderOf,
  writeConfigOf,
} from '../terminal/sample-factory.js'

const MAIN_PATH = fileURLToPath(new URL('../../src/board/main.js', import.meta.url))
const URL_TEXT = 'http://127.0.0.1:4317/'
const USAGE_TEXT = 'Give the projects folder: npm run page -- --projects <dir>'
const CHECKING_STATUS = 'checking GitHub'
const READY_MS = 15_000
const RETRY_MS = 50

function fakeSpawn() {
  const calls = []
  const spawnProcess = (file, args, options) => {
    const child = {
      listeners: {},
      unreffed: false,
      on(event, handler) {
        child.listeners[event] = handler
        return child
      },
      unref() {
        child.unreffed = true
      },
    }
    calls.push({ file, args, options, child })
    return child
  }
  return { calls, spawnProcess }
}

function runMain(args) {
  return new Promise(done => {
    execFile(process.execPath, [MAIN_PATH, ...args], (error, stdout) => done({ code: error?.code ?? 0, stdout }))
  })
}

function freePortOf() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

async function connectedStreamOf(url, signal) {
  try {
    return await fetch(url, { signal })
  } catch (error) {
    if (signal.aborted) throw error
    await delay(RETRY_MS)
    return connectedStreamOf(url, signal)
  }
}

function viewOfEvent(event) {
  const line = event.split('\n').find(text => text.startsWith('data: '))
  return line === undefined ? null : JSON.parse(line.slice('data: '.length))
}

const firstPieceStatusOf = view => view.board.waves[0].pieces[0].status
const sessionLineOf = (view, name) => view.sessions.find(session => session.name === name)?.line

async function checkedViewFrom(url, signal, seen) {
  const response = await connectedStreamOf(url, signal)
  const decoder = new TextDecoder()
  let pending = ''
  for await (const chunk of response.body) {
    pending += decoder.decode(chunk, { stream: true })
    const events = pending.split('\n\n')
    pending = events.pop()
    for (const event of events) {
      const view = viewOfEvent(event)
      if (view === null) continue
      seen.view = view
      if (firstPieceStatusOf(view) !== CHECKING_STATUS) return view
    }
  }
  throw new Error('the stream ended first')
}

async function checkedViewOf(port) {
  const controller = new AbortController()
  const seen = { view: null }
  const timer = setTimeout(() => controller.abort(), READY_MS)
  try {
    return await checkedViewFrom(`http://127.0.0.1:${port}/stream`, controller.signal, seen)
  } catch (error) {
    throw new Error(`no checked view within ${READY_MS} ms (${error.message}); last view: ${JSON.stringify(seen.view)}`)
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

test('open uses start on windows and open on macos', () => {
  const windows = fakeSpawn()
  const macos = fakeSpawn()

  openerOf('win32', windows.spawnProcess)(URL_TEXT)
  openerOf('darwin', macos.spawnProcess)(URL_TEXT)

  assert.deepEqual(
    windows.calls.map(({ file, args }) => [file, args]),
    [['cmd.exe', ['/c', 'start', '""', URL_TEXT]]],
  )
  assert.deepEqual(
    macos.calls.map(({ file, args }) => [file, args]),
    [['open', [URL_TEXT]]],
  )
  assert.deepEqual(windows.calls[0].options, { windowsHide: true, detached: true, stdio: 'ignore' })
  assert.deepEqual(macos.calls[0].options, { detached: true, stdio: 'ignore' })
})

test('a browser that cannot start is ignored', () => {
  const fake = fakeSpawn()

  openerOf('win32', fake.spawnProcess)(URL_TEXT)

  const [{ child }] = fake.calls
  assert.doesNotThrow(() => child.listeners.error(new Error('spawn cmd.exe ENOENT')))
  assert.equal(child.unreffed, true)
})

test('main without a config prints the setup message and exits 1', async t => {
  const temp = await tempFolderOf(t)

  const result = await runMain(['--projects', temp])

  assert.deepEqual(result, { code: 1, stdout: `No factory config at ${configPathOf(temp)}. Run npm run setup first.\n` })
})

test('main without --projects prints how to give it and exits 1', async () => {
  const result = await runMain([])

  assert.deepEqual(result, { code: 1, stdout: `${USAGE_TEXT}\n` })
})

test("the page uses the config's port, workers and repos, and the sprint's repos", async t => {
  const port = await freePortOf()
  const folder = await sampleFactoryOf(t, { port })
  const child = spawn(process.execPath, [...FAKE_GH_ARGS, MAIN_PATH, '--projects', folder], { env: FAKE_GH_ENV })

  try {
    const view = await checkedViewOf(port)

    assert.deepEqual(view.workers, WORKERS)
    assert.deepEqual(view.sessions.map(session => session.name), LANES)
    assert.equal(sessionLineOf(view, 'Ana-2'), '#12 Login page')
    assert.equal(firstPieceStatusOf(view), 'merged #7')
  } finally {
    await stopProcess(child)
  }
})

test('an invalid config prints each error and exits 1', async t => {
  const folder = await tempFolderOf(t)
  await writeConfigOf(folder, config => ({ ...config, workers: [], board: { ...config.board, port: 1 } }))
  const { errors } = await loadConfig(folder)

  assert.ok(errors.length >= 2)
  const result = await runMain(['--projects', folder])

  assert.deepEqual(result, { code: 1, stdout: `${errors.join('\n')}\n` })
})
