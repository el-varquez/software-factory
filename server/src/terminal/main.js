import { watch } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { configPathOf, factoryDirOf, loadConfig } from '../config/load.js'
import { laneNamesOf } from '../config/lanes.js'
import { CLEAR, startLive, systemClock } from './live.js'
import { createGitHubReader, ramMbOf, readLocal, sprintReposOf, watchedFoldersOf } from './read.js'
import { screenOf } from './screen.js'

const HIDE_CURSOR = '\x1b[?25l'
const SHOW_CURSOR = '\x1b[?25h'
const PROJECTS_HINT = 'Give the projects folder: npm run board -- --projects <dir>'
const SIZE_FORM = /^(\d+)x(\d+)$/

function fail(message) {
  console.log(message)
  process.exitCode = 1
  return null
}

function flagsOf() {
  try {
    return parseArgs({ options: { projects: { type: 'string' }, once: { type: 'string' } }, strict: true, allowPositionals: false }).values
  } catch (error) {
    return fail(error.message)
  }
}

function sizeOf(text) {
  const match = SIZE_FORM.exec(text)
  return match ? { columns: Number(match[1]), rows: Number(match[2]) } : null
}

async function configOf(projectsFolder) {
  const loaded = await loadConfig(projectsFolder)
  if (loaded.kind === 'read') return loaded.config
  if (loaded.kind === 'missing') return fail(`No factory config at ${configPathOf(projectsFolder)}. Run npm run setup first.`)
  loaded.errors.forEach(error => console.log(error))
  process.exitCode = 1
  return null
}

function setupOf(projectsFolder, config) {
  return { factoryDir: factoryDirOf(projectsFolder), lanes: laneNamesOf(config), workers: config.workers, repos: config.board.repos }
}

async function main() {
  const flags = flagsOf()
  if (!flags) return
  if (flags.projects === undefined) return fail(PROJECTS_HINT)
  const once = flags.once === undefined ? null : sizeOf(flags.once)
  if (flags.once !== undefined && once === null) return fail('Use --once <columns>x<rows>, e.g. --once 200x51')
  const projectsFolder = path.resolve(flags.projects)
  const config = await configOf(projectsFolder)
  if (!config) return
  const setup = setupOf(projectsFolder, config)
  if (once) await drawOnce(once, setup)
  else drawLive(setup)
}

async function drawOnce(size, { factoryDir, lanes, workers, repos }) {
  const github = await createGitHubReader({ repos, sprintRepos: () => sprintReposOf(factoryDir) }).read()
  const now = Date.now()
  const local = await readLocal(factoryDir, lanes, now)
  const { lines } = screenOf({ ...local, workers, factoryDir, github }, now, { ...size, color: Boolean(process.stdout.isTTY) })
  process.stdout.write(`${lines.join('\n')}\n`)
}

function drawLive({ factoryDir, lanes, workers, repos }) {
  const reader = createGitHubReader({ repos, sprintRepos: () => sprintReposOf(factoryDir) })
  const quit = () => {
    process.stdout.write(SHOW_CURSOR + CLEAR)
    process.exit(0)
  }

  process.stdout.write(HIDE_CURSOR)
  process.on('SIGINT', quit)
  const board = startLive({
    clock: systemClock,
    readLocal: async now => ({ ...(await readLocal(factoryDir, lanes, now)), workers, factoryDir }),
    readGitHub: () => reader.read(),
    sampleRam: ramMbOf,
    screen: (data, now) => screenOf(data, now, { columns: process.stdout.columns, rows: process.stdout.rows, color: true }).lines,
    write: text => process.stdout.write(text),
    folders: watchedFoldersOf(factoryDir, lanes),
    watch,
  })
  process.stdout.on('resize', board.resize)
}

await main()
