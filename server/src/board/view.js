import { isStale } from '../../plugin/software-factory-board/hooks/status.ts'
import { prOf, runningStepOf } from '../../plugin/software-factory-board/hooks/lanes.ts'
import { countsOf, pieceViewsOf } from '../../plugin/software-factory-board/hooks/sprint.ts'
import { elapsed, modelOf, seenOf, shortStampOf, shortTitleOf, subjectOf, taskOf } from '../terminal/screen.js'

const SESSION_ICONS = { busy: 'running', running: 'background', idle: 'done', waiting: 'waiting', silent: 'silent', offline: 'waiting' }
const PIECE_ICONS = { done: 'done', building: 'running', review: 'running', waiting: 'waiting' }
const FLOW_PAIRS = { Orchestrator: 'Adviser', Adviser: 'Orchestrator' }
const FLOW_MS = 10_000
const THOUSAND = 1_000
const MILLION = 1_000_000
const WAITS_ON = /^waiting · #(\d+)$/
const PR_NUMBER = /(?:#|\bPR\s*#?)(\d+)/gi

const notice = (text, tone) => ({ text, tone })
const item = (label, value, tone = 'plain') => ({ label, value, tone })

function slotTextOf(slot) {
  if (!slot) return 'free'
  return slot.what ? `${slot.holder} · ${slot.what}` : slot.holder
}

const queueTextOf = queue => (queue.length ? queue.map(({ holder }) => holder).join(', ') : 'empty')

function statusItemsOf(status, now) {
  if (status.kind === 'missing') return [item('', 'No status file yet.', 'quiet')]
  if (status.kind === 'unreadable') return [item('', "The status file can't be read.", 'warn')]
  const stale = isStale(status, now) ? [item('', `⚠ Status is from ${elapsed(now - status.updatedAt)} ago`, 'warn')] : []
  return [...stale, item('Slot', slotTextOf(status.slot)), item('Queue', queueTextOf(status.queue))]
}

function countOf(tokens) {
  if (tokens < THOUSAND) return String(tokens)
  if (tokens < MILLION) return `${Math.round(tokens / THOUSAND)}k`
  return `${Number((tokens / MILLION).toFixed(1))}M`
}

function tokensOf(lane) {
  if (lane.view === 'offline' || lane.tokens == null || lane.window == null) return ''
  return `${countOf(lane.tokens)} / ${countOf(lane.window)}`
}

function flowOf(lanes, now) {
  const flows = lanes.filter(({ name, sent }) => sent && FLOW_PAIRS[name] === sent.to && now - sent.at <= FLOW_MS)
  const newest = flows.sort((a, b) => b.sent.at - a.sent.at)[0]
  return newest ? { from: newest.name, to: newest.sent.to, id: newest.sent.at.toString(36) } : null
}

const prNumbersIn = what => [...what.matchAll(PR_NUMBER)].map(([, number]) => Number(number))

function repoNamedIn(lane, what) {
  const repo = lane.prRepo?.split('/').at(-1)
  return Boolean(repo) && what.toLowerCase().includes(repo.toLowerCase())
}

function workersOnPrOf(review, workers) {
  const what = review.what ?? ''
  const numbers = prNumbersIn(what)
  const matched = workers.filter(({ pr }) => numbers.includes(pr))
  if (matched.length < 2) return matched
  const named = matched.filter(lane => repoNamedIn(lane, what))
  return named.length ? named : matched
}

function reviewedWorkersOf(reviews, workers) {
  const names = new Set(reviews.flatMap(review => workersOnPrOf(review, workers).map(({ name }) => name)))
  return workers.filter(({ name }) => names.has(name)).map(({ name }) => name)
}

function latestWorkerOf(reviewer, workers, workerNames) {
  const toWorker = reviewer.sent && workerNames.includes(reviewer.sent.to) ? [{ worker: reviewer.sent.to, at: reviewer.sent.at }] : []
  const fromWorkers = workers.filter(({ sent }) => sent?.to === 'Reviewer').map(({ name, sent }) => ({ worker: name, at: sent.at }))
  const newest = [...toWorker, ...fromWorkers].sort((a, b) => b.at - a.at)[0]
  return newest ? [newest.worker] : []
}

function reviewingOf(lanes, workerNames) {
  const reviewer = lanes.find(({ name }) => name === 'Reviewer')
  const workers = lanes.filter(({ name }) => workerNames.includes(name))
  const reviews = reviewer.subagents.filter(({ type }) => type === 'pr-reviewer')
  return reviews.length ? reviewedWorkersOf(reviews, workers) : latestWorkerOf(reviewer, workers, workerNames)
}

function waitsOf(views) {
  return views.flatMap(view => {
    const number = WAITS_ON.exec(view.status)?.[1]
    return number ? [` · ${view.name} waits on #${number}`] : []
  })
}

function sprintOf(sprint, views) {
  if (sprint.kind === 'missing') return { notice: notice('No sprint file yet.', 'quiet') }
  if (sprint.kind === 'unreadable') return { notice: notice("The sprint file can't be read.", 'warn') }
  const { done, total } = countsOf(views)
  const pct = total ? Math.round((done / total) * 1000) / 10 : 0
  return { name: sprint.name, pct, line: `${done} of ${total} done${waitsOf(views).join('')}` }
}

const RECENT_COUNT = 8
const RESTING_STEPS = new Set(['', 'thinking', 'done', 'interrupted', 'session ended'])

const stepOf = lane => (lane.view === 'busy' && !RESTING_STEPS.has(lane.now) ? lane.now : null)

function lineOf(lane, github) {
  const step = stepOf(lane)
  if (step) return step
  if (github && lane.view !== 'offline') {
    const open = prOf(lane, github.open)
    if (open) return `#${open.number} ${shortTitleOf(open.title)}`
    const merged = prOf(lane, github.merged)
    if (merged) return `#${merged.number} merged`
  }
  return taskOf(lane)
}

function childOf(subagent, lane, board) {
  return {
    id: subagent.id,
    type: subagent.type,
    model: modelOf(subagent.model),
    line: subjectOf(subagent, lane, board) ?? subagent.what,
    age: elapsed(board.now - subagent.startedAt),
  }
}

function backgroundChildOf(item, board) {
  return { id: item.id, type: item.kind, model: '', line: item.what, age: elapsed(board.now - item.startedAt), icon: 'background' }
}

const childrenOf = (lane, board) => [...lane.subagents.map(subagent => childOf(subagent, lane, board)), ...lane.background.map(item => backgroundChildOf(item, board))]

const isInActivity = lane => lane.view === 'busy' || lane.subagents.length > 0 || lane.background.length > 0
const activityStepOf = lane => {
  if (lane.view === 'busy') return stepOf(lane) ?? 'thinking'
  return runningStepOf(lane.subagents, lane.background)
}

function activityOf(lanes, board) {
  return lanes.filter(isInActivity).map(lane => ({
    name: lane.name,
    step: activityStepOf(lane),
    task: taskOf(lane),
    age: seenOf(lane, board.now),
    subagents: childrenOf(lane, board),
  }))
}

function recentOf(notes, now) {
  return [...notes]
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_COUNT)
    .map(note => ({ who: note.who, what: note.what, age: elapsed(now - note.at) }))
}

function sessionOf(lane, github, board) {
  return {
    name: lane.name,
    icon: SESSION_ICONS[lane.view],
    age: seenOf(lane, board.now),
    ageTone: lane.view === 'silent' ? 'alert' : 'quiet',
    line: lineOf(lane, github),
    tokens: tokensOf(lane),
    subagents: childrenOf(lane, board),
  }
}

const pieceOf = ({ name, state, status }) => ({ name, icon: PIECE_ICONS[state], nameTone: state === 'done' ? 'plain' : 'bright', status })

function wavesOf(views) {
  const numbers = [...new Set(views.map(({ wave }) => wave))].sort((a, b) => a - b)
  return numbers.map(number => ({ title: `Wave ${number}`, pieces: views.filter(({ wave }) => wave === number).map(pieceOf) }))
}

function countsTextOf(views) {
  if (!views.length) return ''
  const { done, building, waiting } = countsOf(views)
  return `${done} done · ${building} building · ${waiting} to go`
}

function piecesNoticeOf(sprint, views) {
  if (views.length) return null
  if (sprint.kind === 'unreadable') return notice("The sprint file can't be read.", 'warn')
  return notice('No pieces in the sprint file yet.', 'quiet')
}

function skippedOf(sprint) {
  if (sprint.kind !== 'read' || sprint.skipped === 0) return null
  return notice(`${sprint.skipped} ${sprint.skipped === 1 ? 'piece' : 'pieces'} can't be read.`, 'warn')
}

export function viewOf(data, now) {
  const { lanes } = data
  const github = data.github ?? null
  const pullRequests = github ? { open: github.open, merged: github.merged } : null
  const views = data.sprint.kind === 'read' ? pieceViewsOf(data.sprint.pieces, lanes, pullRequests) : []
  const board = { prs: github?.open ?? [], now }
  return {
    stamp: shortStampOf(now),
    status: statusItemsOf(data.status, now),
    workers: data.workers,
    sprint: sprintOf(data.sprint, views),
    sessions: lanes.map(lane => sessionOf(lane, github, board)),
    flow: flowOf(lanes, now),
    reviewing: reviewingOf(lanes, data.workers),
    activity: activityOf(lanes, board),
    recent: recentOf(data.notes ?? [], now),
    board: { counts: countsTextOf(views), waves: wavesOf(views), notice: piecesNoticeOf(data.sprint, views), skipped: skippedOf(data.sprint) },
  }
}
