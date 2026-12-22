import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

import { defaultConfigOf } from '../../src/config/defaults.js'
import { configPathOf, configTextOf, factoryDirOf } from '../../src/config/load.js'

const MAIN = fileURLToPath(new URL('../../src/terminal/main.js', import.meta.url))
const PROJECTS_HINT = 'Give the projects folder: npm run board -- --projects <dir>'

function runMain(args) {
  return new Promise(resolve => {
    execFile(process.execPath, [MAIN, ...args], (error, stdout) => resolve({ code: error?.code ?? 0, stdout }))
  })
}

async function tempFolderOf(t) {
  const folder = await mkdtemp(path.join(tmpdir(), 'factory-board-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  return folder
}

async function writeConfigOf(folder) {
  await mkdir(factoryDirOf(folder), { recursive: true })
  await writeFile(configPathOf(folder), configTextOf(defaultConfigOf({ projectsFolder: folder, userName: 'Ana' })))
}

async function writeLaneOf(folder, name, file) {
  const lanesFolder = path.join(factoryDirOf(folder), 'lanes')
  await mkdir(lanesFolder, { recursive: true })
  await writeFile(path.join(lanesFolder, `${name}.json`), JSON.stringify(file))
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

test('a wrong --once size prints its form and exits 1', async t => {
  const temp = await tempFolderOf(t)
  await writeConfigOf(temp)

  const { code, stdout } = await runMain(['--projects', temp, '--once', 'big'])

  assert.equal(stdout, 'Use --once <columns>x<rows>, e.g. --once 200x51\n')
  assert.equal(code, 1)
})
