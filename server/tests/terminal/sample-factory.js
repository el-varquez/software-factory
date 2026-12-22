import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { defaultConfigOf } from '../../src/config/defaults.js'
import { configPathOf, configTextOf, factoryDirOf } from '../../src/config/load.js'

export const WORKERS = ['Ana-1', 'Ana-2']
export const LANES = ['Orchestrator', 'Adviser', ...WORKERS, 'Reviewer']

const SAMPLE_PORT = 4317
const SAMPLE_REPOS = ['acme/web']

const LOGIN_PULL_REQUEST = {
  number: 12,
  title: 'feat: Login page, with a form',
  headRefName: 'feat/login',
  headRefOid: 'h12',
  isDraft: false,
  author: { login: 'ana-dev' },
  createdAt: '2026-12-07T10:00:00Z',
  statusCheckRollup: [
    {
      name: 'test',
      workflowName: 'ci',
      status: 'COMPLETED',
      conclusion: 'SUCCESS',
      startedAt: '2026-12-07T10:00:00Z',
      completedAt: '2026-12-07T10:02:00Z',
    },
  ],
}

const SEARCH_PULL_REQUEST = {
  number: 7,
  title: 'feat: Search route',
  headRefName: 'feat/search-route',
  mergedAt: '2026-12-07T09:00:00Z',
}

const FAKE_GH_ANSWERS = {
  'acme/web open': [LOGIN_PULL_REQUEST],
  'acme/api merged': [SEARCH_PULL_REQUEST],
}

const SPRINT = {
  name: 'Example sprint',
  pieces: [{ name: 'Search route', wave: 1, repo: 'acme/api', branch: 'feat/search-route' }],
}

export const FAKE_GH_ARGS = ['--import', new URL('./fake-gh.js', import.meta.url).href]
export const FAKE_GH_ENV = { ...process.env, FAKE_GH: JSON.stringify(FAKE_GH_ANSWERS) }

export async function tempFolderOf(t) {
  const folder = await mkdtemp(path.join(tmpdir(), 'factory-board-'))
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  return folder
}

export async function writeConfigOf(folder, change = config => config) {
  await mkdir(factoryDirOf(folder), { recursive: true })
  await writeFile(configPathOf(folder), configTextOf(change(defaultConfigOf({ projectsFolder: folder, userName: 'Ana' }))))
}

export async function writeLaneOf(folder, name, file) {
  const lanesFolder = path.join(factoryDirOf(folder), 'lanes')
  await mkdir(lanesFolder, { recursive: true })
  await writeFile(path.join(lanesFolder, `${name}.json`), JSON.stringify(file))
}

async function writeSprintOf(folder) {
  await writeFile(path.join(factoryDirOf(folder), 'sprint.json'), JSON.stringify(SPRINT))
}

export async function sampleFactoryOf(t, { port = SAMPLE_PORT } = {}) {
  const folder = await tempFolderOf(t)
  await writeConfigOf(folder, config => ({ ...config, workers: [...WORKERS], board: { port, repos: [...SAMPLE_REPOS] } }))
  await writeLaneOf(folder, 'Ana-2', {
    state: 'busy',
    task: 'add the login page',
    now: 'thinking',
    branch: '',
    pr: 12,
    prRepo: 'acme/web',
    lastSeen: Date.now(),
  })
  await writeSprintOf(folder)
  return folder
}

export async function stopProcess(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = once(child, 'exit')
  child.kill()
  await exited
}
