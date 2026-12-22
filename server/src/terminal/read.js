import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { freemem } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { statusOf } from '../../plugin/software-factory-board/hooks/status.ts'
import { SILENT_MS } from '../../plugin/software-factory-board/hooks/lanes.ts'
import { isOnGitHub, mergedArgs, sprintFileOf } from '../../plugin/software-factory-board/hooks/sprint.ts'

export const SUBAGENT_STALE_MS = 60 * 60 * 1000

const GH_TIMEOUT_MS = 20_000
const MINUTE_MS = 60_000
const GH_UNSET_TIME = Date.parse('0001-01-01T00:00:00Z')
const FAILING = new Set(['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'])
const PASSING = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED'])
const NOTE_COLORS = new Set(['green', 'yellow', 'red'])
const ENDS_WITH_OFFSET = /(?:Z|[+-]\d{2}:\d{2})$/
const LANES_FOLDER = 'lanes'
const STATUS_FILE = 'status.json'
const SPRINT_FILE = 'sprint.json'

const laneFileName = name => `${name}.json`
const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = value => typeof value === 'string'
const textOr = value => (isText(value) ? value : '')
const finiteOr = value => (Number.isFinite(value) ? value : null)

function recordOf(text) {
  if (text === undefined) return undefined
  try {
    const value = JSON.parse(text)
    return isRecord(value) ? value : undefined
  } catch {
    return undefined
  }
}

const sentOf = (value, lanes) => (isRecord(value) && lanes.includes(value.to) && Number.isFinite(value.at) ? { to: value.to, at: value.at } : null)

function laneFieldsOf(file, lanes) {
  return {
    task: textOr(file.task),
    now: textOr(file.now),
    branch: textOr(file.branch),
    pr: Number.isInteger(file.pr) ? file.pr : null,
    prRepo: isText(file.prRepo) ? file.prRepo : null,
    ctx: finiteOr(file.ctx),
    tokens: finiteOr(file.tokens),
    window: finiteOr(file.window),
    lastSeen: finiteOr(file.lastSeen),
    sent: sentOf(file.sent, lanes),
  }
}

const isEnded = file => !file || file.now === 'session ended'

function laneViewOf(file, lastSeen, now, background, subagents) {
  if (isEnded(file)) return 'offline'
  if (file.state === 'busy' && now - (lastSeen ?? 0) > SILENT_MS) return 'silent'
  if (file.state === 'waiting') return 'waiting'
  if (file.state === 'busy') return 'busy'
  return background.length || subagents.length ? 'running' : 'idle'
}

const isSubagent = item =>
  isRecord(item) &&
  isText(item.id) &&
  isText(item.type) &&
  isText(item.what) &&
  Number.isFinite(item.startedAt) &&
  (isText(item.model) || item.model === null)

const isFreshAt = (lastSeen, now) => lastSeen !== null && now - lastSeen <= SUBAGENT_STALE_MS

function subagentsOf(list, lastSeen, now) {
  if (!Array.isArray(list) || !isFreshAt(lastSeen, now)) return []
  return list.filter(isSubagent).map(({ id, type, model, what, startedAt }) => ({ id, type, model, what, startedAt }))
}

const BACKGROUND_KINDS = new Set(['monitor', 'shell', 'workflow'])
const isBackground = item => isRecord(item) && isText(item.id) && BACKGROUND_KINDS.has(item.kind) && isText(item.what) && Number.isFinite(item.startedAt)

function backgroundOf(file, lastSeen, now) {
  if (isEnded(file) || !Array.isArray(file.background) || !isFreshAt(lastSeen, now)) return []
  return file.background.filter(isBackground).map(({ id, kind, what, startedAt }) => ({ id, kind, what, startedAt }))
}

const subagentsOfLane = (file, lastSeen, now) => (isEnded(file) ? [] : subagentsOf(file.subagents, lastSeen, now))

export function laneOf(name, text, now, lanes) {
  const file = recordOf(text)
  const fields = laneFieldsOf(file ?? {}, lanes)
  const background = backgroundOf(file, fields.lastSeen, now)
  const subagents = subagentsOfLane(file, fields.lastSeen, now)
  const view = laneViewOf(file, fields.lastSeen, now, background, subagents)
  return { name, view, ...fields, subagents, background }
}

const offsetDateOf = value => (isText(value) && ENDS_WITH_OFFSET.test(value) ? Date.parse(value) : NaN)

const isNote = item =>
  isRecord(item) && Number.isFinite(offsetDateOf(item.at)) && isText(item.who) && isText(item.what) && (item.color == null || NOTE_COLORS.has(item.color))

export function notesOf(text) {
  const recent = recordOf(text)?.recent
  if (!Array.isArray(recent)) return []
  return recent.filter(isNote).map(item => ({ at: offsetDateOf(item.at), who: item.who, what: item.what, color: item.color ?? null }))
}

function timeOf(value) {
  const ms = isText(value) ? Date.parse(value) : NaN
  return Number.isFinite(ms) && ms !== GH_UNSET_TIME ? ms : null
}

const timesOf = (checks, field) => checks.map(check => timeOf(check[field])).filter(ms => ms !== null)
const earliestOf = times => (times.length ? Math.min(...times) : null)
const latestOf = times => (times.length ? Math.max(...times) : null)
const isCompleted = check => check.status === 'COMPLETED'
const hasWorkflow = check => isText(check.workflowName) && check.workflowName !== ''

function minutesOf(check) {
  const started = timeOf(check.startedAt)
  const completed = timeOf(check.completedAt)
  return started && completed ? Math.ceil((completed - started) / MINUTE_MS) : 0
}

const billedMinutesOf = checks => checks.filter(hasWorkflow).reduce((sum, check) => sum + minutesOf(check), 0)

export function ciOf(rollup, actionRequiredShas, headRefOid, readAt = null) {
  const checks = Array.isArray(rollup) ? rollup : []
  if (checks.length === 0) return actionRequiredShas.includes(headRefOid) ? { kind: 'approval' } : { kind: 'none' }
  const allCompleted = checks.every(isCompleted)
  const failing = checks.find(check => FAILING.has(check.conclusion))
  if (failing) return { kind: 'failed', job: textOr(failing.name), finishedAt: allCompleted ? latestOf(timesOf(checks, 'completedAt')) : null }
  if (!allCompleted) return { kind: 'running', since: earliestOf(timesOf(checks, 'startedAt')) ?? readAt }
  if (checks.every(check => PASSING.has(check.conclusion))) {
    return { kind: 'passed', billedMinutes: billedMinutesOf(checks), finishedAt: latestOf(timesOf(checks, 'completedAt')) }
  }
  return { kind: 'none' }
}

const execFileAsync = promisify(execFile)

async function runGh(args) {
  const { stdout } = await execFileAsync('gh', args, { timeout: GH_TIMEOUT_MS })
  return stdout
}

const openArgs = repo => ['pr', 'list', '--repo', repo, '--state', 'open', '--json', 'number,title,headRefName,headRefOid,isDraft,author,createdAt,statusCheckRollup']
const actionRequiredArgs = repo => ['run', 'list', '--repo', repo, '--status', 'action_required', '--limit', '20', '--json', 'headSha']

async function listOf(run, args) {
  const list = JSON.parse(await run(args))
  if (!Array.isArray(list)) throw new Error(`gh ${args.join(' ')} gave no list`)
  return list
}

const hasNoChecks = pr => !Array.isArray(pr.statusCheckRollup) || pr.statusCheckRollup.length === 0

async function readRepo(run, repo) {
  const openPrs = await listOf(run, openArgs(repo))
  const mergedPrs = await listOf(run, mergedArgs(repo))
  const actionRequired = openPrs.some(hasNoChecks) ? await listOf(run, actionRequiredArgs(repo)) : []
  return { repo, openPrs, mergedPrs, actionRequiredShas: actionRequired.map(entry => entry.headSha) }
}

const minutesKeyOf = (repo, pr) => `${repo}#${pr.number}@${pr.headRefOid}`

function openPrOf(repo, pr, ci) {
  return {
    repo,
    number: pr.number,
    title: textOr(pr.title),
    branch: textOr(pr.headRefName),
    isDraft: pr.isDraft === true,
    author: textOr(pr.author?.login),
    createdAt: Date.parse(pr.createdAt),
    ci,
  }
}

const mergedPrOf = (repo, pr) => ({ repo, number: pr.number, title: textOr(pr.title), branch: textOr(pr.headRefName), mergedAt: Date.parse(pr.mergedAt) })

async function reposToReadOf(repos, sprintRepos) {
  const fromSprint = [...new Set(await sprintRepos())]
  return [...repos, ...fromSprint.filter(repo => !repos.includes(repo))]
}

export function createGitHubReader({ run = runGh, repos, sprintRepos = async () => [] }) {
  let lastFullRead = null
  let reading = null
  let minutesByHead = new Map()

  function withKnownMinutes(ci, key, kept) {
    if (ci.kind !== 'passed') return ci
    const billedMinutes = minutesByHead.get(key) ?? ci.billedMinutes
    kept.set(key, billedMinutes)
    return { ...ci, billedMinutes }
  }

  function openOf({ repo, openPrs, actionRequiredShas }, checkedAt, kept) {
    return openPrs.map(pr => {
      const ci = ciOf(pr.statusCheckRollup, actionRequiredShas, pr.headRefOid, checkedAt)
      return openPrOf(repo, pr, withKnownMinutes(ci, minutesKeyOf(repo, pr), kept))
    })
  }

  async function readAll() {
    const checkedAt = Date.now()
    const found = []
    for (const repo of await reposToReadOf(repos, sprintRepos)) found.push(await readRepo(run, repo))
    const kept = new Map()
    const open = found.flatMap(repoRead => openOf(repoRead, checkedAt, kept))
    const merged = found.flatMap(({ repo, mergedPrs }) => mergedPrs.map(pr => mergedPrOf(repo, pr)))
    minutesByHead = kept
    return { checkedAt, open, merged }
  }

  function read() {
    reading ??= readAll()
      .then(
        data => {
          lastFullRead = data
          return data
        },
        () => lastFullRead,
      )
      .finally(() => {
        reading = null
      })
    return reading
  }

  return { read }
}

const textAt = path => readFile(path, 'utf8').catch(() => undefined)

export function ramMbOf() {
  const bytes = freemem()
  return bytes > 0 ? bytes / 2 ** 20 : null
}

export async function readLocal(factoryDir, lanes, now) {
  const laneRows = await Promise.all(lanes.map(async name => laneOf(name, await textAt(join(factoryDir, LANES_FOLDER, laneFileName(name))), now, lanes)))
  const statusText = await textAt(join(factoryDir, STATUS_FILE))
  const sprint = sprintFileOf(await textAt(join(factoryDir, SPRINT_FILE)))
  return { lanes: laneRows, status: statusOf(statusText), sprint, notes: notesOf(statusText), ramMb: ramMbOf() }
}

export async function sprintReposOf(factoryDir) {
  const sprint = sprintFileOf(await textAt(join(factoryDir, SPRINT_FILE)))
  if (sprint.kind !== 'read') return []
  return [...new Set(sprint.pieces.map(piece => piece.repo).filter(isOnGitHub))]
}

const silentAt = lane => (lane.view === 'busy' ? lane.lastSeen + SILENT_MS + 1 : Infinity)
const itemsStaleAt = lane => (lane.subagents.length || lane.background.length ? lane.lastSeen + SUBAGENT_STALE_MS + 1 : Infinity)

export function nextLaneChangeOf(lanes, now) {
  return Math.min(...lanes.flatMap(lane => [silentAt(lane), itemsStaleAt(lane)]).filter(at => at > now))
}

export function watchedFoldersOf(factoryDir, lanes) {
  return [
    { dir: join(factoryDir, LANES_FOLDER), names: lanes.map(laneFileName) },
    { dir: factoryDir, names: [STATUS_FILE, SPRINT_FILE] },
  ]
}
