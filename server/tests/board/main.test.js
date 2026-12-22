import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

import { configPathOf } from '../../src/config/load.js'
import { openerOf } from '../../src/board/main.js'

const MAIN_PATH = fileURLToPath(new URL('../../src/board/main.js', import.meta.url))
const URL_TEXT = 'http://127.0.0.1:4317/'
const USAGE_TEXT = 'Give the projects folder: npm run page -- --projects <dir>'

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
  const temp = await mkdtemp(join(tmpdir(), 'board-main-'))
  t.after(() => rm(temp, { recursive: true, force: true }))

  const result = await runMain(['--projects', temp])

  assert.deepEqual(result, { code: 1, stdout: `No factory config at ${configPathOf(temp)}. Run npm run setup first.\n` })
})

test('main without --projects prints how to give it and exits 1', async () => {
  const result = await runMain([])

  assert.deepEqual(result, { code: 1, stdout: `${USAGE_TEXT}\n` })
})
