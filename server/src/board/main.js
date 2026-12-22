import { spawn } from 'node:child_process'
import { realpathSync, watch } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { configPathOf, factoryDirOf, loadConfig } from '../config/load.js'
import { laneNamesOf } from '../config/lanes.js'
import { startFeed, systemClock } from '../terminal/live.js'
import { createGitHubReader, ramMbOf, readLocal, sprintReposOf, watchedFoldersOf } from '../terminal/read.js'
import { createHub } from './hub.js'
import { handlerOf, startServer } from './http.js'
import { viewOf } from './view.js'

const CLIENT_SOURCE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'client', 'src')
const OPTIONS = { projects: { type: 'string' }, open: { type: 'boolean' } }
const USAGE_TEXT = 'Give the projects folder: npm run page -- --projects <dir>'

export function openerOf(platform, spawnProcess = spawn) {
  return url => {
    const child =
      platform === 'win32'
        ? spawnProcess('cmd.exe', ['/c', 'start', '""', url], { windowsHide: true, detached: true, stdio: 'ignore' })
        : spawnProcess('open', [url], { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
  }
}

function startBoardFeed(hub, { factoryDir, lanes, workers, repos }) {
  const reader = createGitHubReader({ repos, sprintRepos: () => sprintReposOf(factoryDir) })
  startFeed({
    clock: systemClock,
    readLocal: async now => ({ ...(await readLocal(factoryDir, lanes, now)), workers }),
    readGitHub: () => reader.read(),
    sampleRam: ramMbOf,
    folders: watchedFoldersOf(factoryDir, lanes),
    watch,
    show: (data, now) => hub.publish(viewOf(data, now)),
  })
}

function fail(lines) {
  for (const line of lines) console.log(line)
  process.exitCode = 1
}

function flagsOf(args) {
  try {
    return parseArgs({ args, options: OPTIONS, strict: true, allowPositionals: false }).values
  } catch (error) {
    fail([error.message])
    return null
  }
}

function startBoard({ config, projectsFolder, open }) {
  const factoryDir = factoryDirOf(projectsFolder)
  const lanes = laneNamesOf(config)
  const { port, repos } = config.board
  const hub = createHub()
  const server = createServer(handlerOf({ hub, readStatic: file => readFile(join(CLIENT_SOURCE, file)), port }))
  server.on('listening', () => startBoardFeed(hub, { factoryDir, lanes, workers: config.workers, repos }))
  startServer({
    server,
    port,
    open: open ? openerOf(process.platform) : null,
    log: text => console.log(text),
    exit: code => process.exit(code),
  })
}

async function main(args) {
  const flags = flagsOf(args)
  if (flags === null) return
  if (!flags.projects) {
    fail([USAGE_TEXT])
    return
  }
  const projectsFolder = resolve(flags.projects)
  const loaded = await loadConfig(projectsFolder)
  if (loaded.kind === 'missing') {
    fail([`No factory config at ${configPathOf(projectsFolder)}. Run npm run setup first.`])
    return
  }
  if (loaded.kind === 'invalid') {
    fail(loaded.errors)
    return
  }
  startBoard({ config: loaded.config, projectsFolder, open: flags.open })
}

function isRunAsScript() {
  return process.argv[1] !== undefined && realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(import.meta.url))
}

if (isRunAsScript()) void main(process.argv.slice(2))
