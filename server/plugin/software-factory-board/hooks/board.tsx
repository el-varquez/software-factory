import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, RenderChildren, Timer } from 'claude-code'

import type { BackgroundTask, Board, GitHub, LaneName, PrRef, PullRequest, RecentEvent, SprintFile, StatusFile, Subagent } from '../types'
import type { Factory } from './factory'
import { readFactory } from './factory'
import { BACKGROUND_STALE_MS, clip, prMerged, prOf, readLanes, readRegistry, repoShort, runningStepOf, viewOf } from './lanes'
import type { LaneView } from './lanes'
import { reportSessionStart } from './reporter'
import { isStale, readStatus } from './status'
import { countsOf, isOnGitHub, mergedArgs, pieceViewsOf, sprintFile, sprintFileOf } from './sprint'

export const PANE = 'factory'
const FAST_MS = 3_000
const SLOW_MS = 60_000
const RECENT = 6
const BACKGROUND_BLUE = '#3B78FF'
const NO_FACTORY_HEADER = 'FACTORY_DIR is not set. Run npm run setup in your projects folder.'

const EMPTY: Board = { laneNames: [], lanes: [], registry: [], github: null, status: { kind: 'missing' }, sprint: { kind: 'missing' }, ramMb: null, recent: [], refreshedAt: 0 }
export const board = atom({ plugin: 'software-factory-board', key: 'board' } as const, EMPTY)

let timers: Timer[] = []
let factory: Factory | null = null
let lastReadAt = 0
let drawn: PaneView | null = null

async function gh($: EngineInterface, argv: string[]): Promise<unknown> {
  try {
    const run = await $.process.run(['gh', ...argv])
    return run.exitCode === 0 ? JSON.parse(run.stdout) : undefined
  } catch {
    return undefined
  }
}

type RawPr = { number: number; title: string; headRefName: string; isDraft: boolean }

async function openPrsOf($: EngineInterface, repo: string): Promise<PullRequest[] | undefined> {
  const prs = (await gh($, ['pr', 'list', '--repo', repo, '--state', 'open', '--json', 'number,title,headRefName,isDraft'])) as RawPr[] | undefined
  return prs?.map((p): PullRequest => ({ repo, number: p.number, title: p.title, branch: p.headRefName, isDraft: p.isDraft })).sort((a, b) => a.number - b.number)
}

type RawMerged = { number: number; headRefName: string }

async function mergedPrsOf($: EngineInterface, repo: string): Promise<PrRef[] | undefined> {
  const prs = (await gh($, mergedArgs(repo))) as RawMerged[] | undefined
  return prs?.map((p): PrRef => ({ repo, number: p.number, branch: p.headRefName }))
}

export async function fetchGitHub($: EngineInterface, repos: readonly string[]): Promise<GitHub | null> {
  const prs: PullRequest[] = []
  const merged: PrRef[] = []
  for (const repo of repos) {
    const open = await openPrsOf($, repo)
    if (!open) return null
    const done = await mergedPrsOf($, repo)
    if (!done) return null
    prs.push(...open)
    merged.push(...done)
  }
  return { repos: [...repos], prs, merged, checkedAt: await $.clock.now() }
}

export function reposOf(factory: Factory, sprint: SprintFile): string[] {
  const piecesOnGitHub = sprint.kind === 'read' ? sprint.pieces.map(piece => piece.repo).filter(isOnGitHub) : []
  return [...new Set([...factory.repos, ...piecesOnGitHub])]
}

async function freeRamMb($: EngineInterface): Promise<number | null> {
  if ((await $.session.info()).platform !== 'windows') return null
  const run = await $.process.run(['powershell', '-NoProfile', '-Command', '(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory']).catch(() => undefined)
  const kb = Number(run?.stdout.trim())
  return run?.exitCode === 0 && kb > 0 ? Math.round(kb / 1024) : null
}

export function changes(before: Board, after: Board, at: number): RecentEvent[] {
  const events: RecentEvent[] = []
  const say = (lane: string, text: string) => events.push({ at, lane, text })
  for (const lane of after.lanes) {
    const was = before.lanes.find(l => l.name === lane.name)
    if (!was) continue
    if (lane.task && lane.task !== was.task) say(lane.name, `new task: ${clip(lane.task, 40)}`)
    if (lane.pr && lane.pr !== was.pr) say(lane.name, `opened PR #${lane.pr}`)
    if (lane.state === 'waiting' && was.state !== 'waiting') say(lane.name, 'asked a question')
  }
  if (before.github && after.github) {
    const stillOpen = after.github.prs
    for (const pr of before.github.prs) {
      if (after.github.repos.includes(pr.repo) && !stillOpen.some(p => p.repo === pr.repo && p.number === pr.number)) say('GitHub', `${repoShort(pr.repo)} #${pr.number} merged or closed`)
    }
  }
  return events
}

async function readSprint($: EngineInterface, dir: string): Promise<SprintFile> {
  return sprintFileOf(await $.fs.read(sprintFile(dir)).catch(() => undefined))
}

type Fresh = Pick<Board, 'laneNames' | 'lanes' | 'registry' | 'status' | 'sprint'> & { github: GitHub | null | undefined; ramMb: number | null | undefined }

function boardAfter(before: Board, fresh: Fresh, now: number): Board {
  const after: Board = {
    ...before,
    laneNames: fresh.laneNames,
    lanes: fresh.lanes,
    registry: fresh.registry,
    status: fresh.status,
    sprint: fresh.sprint,
    github: fresh.github ?? before.github,
    ramMb: fresh.ramMb === undefined ? before.ramMb : fresh.ramMb,
    refreshedAt: now,
  }
  return { ...after, recent: [...changes(before, after, now), ...before.recent].slice(0, RECENT) }
}

async function refresh($: EngineInterface, withGitHub: boolean) {
  const current = factory
  if (!current) return
  const [lanes, registry, status, sprint] = await Promise.all([readLanes($, current), readRegistry($), readStatus($, current.dir), readSprint($, current.dir)])
  const github = withGitHub ? await fetchGitHub($, reposOf(current, sprint)) : undefined
  const ramMb = withGitHub ? await freeRamMb($) : undefined
  const now = await $.clock.now()
  const fresh: Fresh = { laneNames: current.lanes, lanes, registry, status, sprint, github, ramMb }
  lastReadAt = now
  if (!drawsAgain(drawn, boardAfter(await read($, board), fresh, now), now)) return
  await update($, board, before => boardAfter(before, fresh, now))
}

async function readConfig($: EngineInterface) {
  factory = await readFactory($)
  const laneNames = factory?.lanes ?? null
  await update($, board, before => ({ ...before, laneNames }))
}

function startPolling($: EngineInterface) {
  if (timers.length) return
  const quietly = (withGitHub: boolean) => refresh($, withGitHub).catch(err => $.ui.log(`software-factory-board: ${String(err)}`))
  void quietly(true)
  timers = [$.clock.every(FAST_MS, () => void quietly(false)), $.clock.every(SLOW_MS, () => void quietly(true))]
}

function stopPolling() {
  timers.forEach(t => t.cancel())
  timers = []
}

const ago = (now: number, at: number) => {
  const s = Math.max(0, Math.round((now - at) / 1000))
  return s < 90 ? `${s} s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`
}

const PILL: Record<LaneView, { text: string; color: string }> = {
  busy: { text: '● busy', color: 'success' },
  idle: { text: '○ idle', color: 'inactive' },
  waiting: { text: '⚠ waiting', color: 'warning' },
  running: { text: '● running', color: BACKGROUND_BLUE },
  silent: { text: '⚠ silent', color: 'error' },
  offline: { text: '· offline', color: 'subtle' },
}

type Line = { text: string; color?: string; dim?: boolean }

const blueLine = (label: string, what: string, startedAt: number, now: number): Line => ({
  text: [`● ${label}`, what, ago(now, startedAt)].filter(Boolean).join(' · '),
  color: BACKGROUND_BLUE,
})

const backgroundLine = (task: BackgroundTask, now: number): Line => blueLine(task.kind, task.what, task.startedAt, now)

const subagentLine = (subagent: Subagent, now: number): Line => blueLine(subagent.type, subagent.what, subagent.startedAt, now)

function staleLines(status: StatusFile, now: number): Line[] {
  return status.kind === 'read' && isStale(status, now) ? [{ text: `⚠ Status is from ${ago(now, status.updatedAt)}`, color: 'warning' }] : []
}

function sprintLines(state: Board): Line[] {
  const { sprint, github } = state
  if (sprint.kind === 'missing') return [{ text: 'No sprint file yet.', dim: true }]
  if (sprint.kind === 'unreadable') return [{ text: "The sprint file can't be read.", color: 'warning' }]
  const { done, total } = countsOf(pieceViewsOf(sprint.pieces, state.lanes, github ? { open: github.prs, merged: github.merged } : null))
  const skipped: Line[] = sprint.skipped ? [{ text: `${sprint.skipped} ${sprint.skipped === 1 ? 'piece' : 'pieces'} can't be read.`, color: 'warning' }] : []
  return [{ text: `${sprint.name} · ${done} of ${total} done` }, ...skipped]
}

function slotLines(status: StatusFile, now: number): Line[] {
  if (status.kind === 'missing') return [{ text: 'No status file yet.', dim: true }]
  if (status.kind === 'unreadable') return [{ text: "The status file can't be read.", color: 'warning' }]
  const stale = isStale(status, now)
  const { slot, queue } = status
  return [
    { text: slot ? `slot: ${slot.holder} · ${slot.what}` : 'slot: free', dim: stale },
    ...(queue.length ? [{ text: `next: ${queue.map(waiting => `${waiting.holder} ${waiting.what}`).join(', ')}`, dim: stale }] : []),
  ]
}

const headerLines = (state: Board, now: number): Line[] => [...staleLines(state.status, now), ...sprintLines(state), ...slotLines(state.status, now)]

type LaneCard = { name: LaneName; pill: { text: string; color: string }; task: string; step: string; background: Line[]; pr: string; prState: string | null; merged: boolean; ctx: string }

export type PaneView = { updated: string; header: Line[]; ram: string; lanes: LaneCard[]; prs: string[] | null; recent: string[] }

const prText = (pr: PullRequest) => `${repoShort(pr.repo)} #${pr.number}${pr.isDraft ? ' draft' : ''} · ${pr.title}`
const recentText = (event: RecentEvent) => `${new Date(event.at).toTimeString().slice(0, 5)} ${event.lane} · ${event.text}`

function laneCardOf(name: LaneName, state: Board, now: number): LaneCard {
  const prs = state.github?.prs
  const lane = state.lanes.find(l => l.name === name)
  const registered = state.registry.filter(r => r.name === name).sort((a, b) => b.updatedAt - a.updatedAt)[0]
  const view = viewOf(lane, registered, now)
  const pr = prs ? prOf(lane, prs) : undefined
  const number = pr?.number ?? lane?.pr
  const fresh = lane !== undefined && view !== 'offline' && now - lane.lastSeen <= BACKGROUND_STALE_MS
  const shownSubagents = fresh ? (lane?.subagents ?? []) : []
  const shownTasks = fresh ? (lane?.background ?? []) : []
  const resting = view === 'idle' || view === 'offline'
  const step = view === 'running' ? `now: ${runningStepOf(shownSubagents, shownTasks)}` : `${resting ? 'last' : 'now'}: ${lane?.now || '—'}`
  return {
    name,
    pill: PILL[view],
    task: lane?.task || (view === 'offline' ? 'not running' : 'no task yet'),
    step: `${step}${lane ? ` · ${ago(now, lane.lastSeen)}` : ''}`,
    background: [...shownSubagents.map(subagent => subagentLine(subagent, now)), ...shownTasks.map(task => backgroundLine(task, now))],
    pr: number ? `PR #${number}` : 'no PR',
    prState: pr ? (pr.isDraft ? 'draft' : 'open') : null,
    merged: state.github ? pr === undefined && prMerged(lane, state.github.merged) : false,
    ctx: lane?.ctx != null ? `ctx ${lane.ctx}%` : '',
  }
}

export function paneOf(state: Board, now: number, readAt = state.refreshedAt): PaneView {
  if (state.laneNames === null) return { updated: '', header: [{ text: NO_FACTORY_HEADER, color: 'warning' }], ram: '', lanes: [], prs: null, recent: [] }
  return {
    updated: readAt ? `updated ${ago(now, readAt)}` : 'loading…',
    header: headerLines(state, now),
    ram: state.ramMb ? `RAM ${(state.ramMb / 1024).toFixed(1)} GB free` : '',
    lanes: state.laneNames.map(name => laneCardOf(name, state, now)),
    prs: state.github ? state.github.prs.map(prText) : null,
    recent: state.recent.map(recentText),
  }
}

export const drawsAgain = (last: PaneView | null, after: Board, now: number) => JSON.stringify(paneOf(after, now)) !== JSON.stringify(last)

export function registerBoard(on: On) {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await reportSessionStart($)
    await readConfig($)
    await $.command.register({ name: 'factory', description: 'Open the factory board: every session, its PR, the sprint and the slot' })
    if ((await $.ui.panes()).some(p => p.id === PANE)) startPolling($)
    return started
  })

  on('command.run', { command: 'factory' }, async $ => {
    await readConfig($)
    const opened = await $.ui.open({ id: PANE, title: 'Factory' })
    startPolling($)
    return { text: opened.isPlaced ? 'Factory board opened.' : `Factory board is open but not shown: ${opened.reason}` }
  })

  on('ui.close', { id: PANE }, async ($, e, next) => {
    stopPolling()
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const state = await read($, board)
    const now = await $.clock.now()
    const pane = paneOf(state, now, Math.max(state.refreshedAt, lastReadAt))
    drawn = pane
    const width = e.props.bodyColumns - 4
    const factoryKnown = state.laneNames !== null
    const line = ({ text, color, dim }: Line) => (
      <Text color={color} dimColor={dim}>
        {text}
      </Text>
    )
    const card = (accent: string, children: RenderChildren) => (
      <Box flexDirection="column" borderStyle="round" borderColor={accent} paddingX={1}>
        {children}
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1}>
        {card('subtle', [
          <Box flexDirection="row" justifyContent="space-between">
            <Text bold>FACTORY</Text>
            <Text dimColor>{pane.updated}</Text>
          </Box>,
          ...pane.header.map(line),
          <Text dimColor>{pane.ram}</Text>,
        ])}
        {pane.lanes.map(lane =>
          card(lane.pill.color, [
            <Box flexDirection="row" justifyContent="space-between">
              <Text bold>{lane.name.toUpperCase()}</Text>
              <Text color={lane.pill.color} bold>{lane.pill.text}</Text>
            </Box>,
            <Text>{lane.task}</Text>,
            <Text dimColor>{lane.step}</Text>,
            ...lane.background.map(line),
            <Box flexDirection="row" gap={1}>
              <Text>{lane.pr}</Text>
              {lane.prState && <Text dimColor>{lane.prState}</Text>}
              {lane.merged && <Text dimColor>merged</Text>}
              <Text dimColor>{lane.ctx}</Text>
            </Box>,
          ]),
        )}
        {factoryKnown && card('subtle', [
          <Text bold dimColor>OPEN PRS</Text>,
          ...(!pane.prs ? [<Text dimColor>GitHub not read yet.</Text>] : pane.prs.length ? pane.prs.map(text => <Text>{clip(text, width)}</Text>) : [<Text dimColor>No open PRs.</Text>]),
        ])}
        {factoryKnown && card('subtle', [
          <Text bold dimColor>RECENT</Text>,
          ...(pane.recent.length ? pane.recent.map(text => <Text>{text}</Text>) : [<Text dimColor>Nothing yet.</Text>]),
        ])}
      </Box>
    )
  })
}
