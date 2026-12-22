import { expect, mock, test } from 'claude-code/testing'
import type { EngineInterface, On, ProcessRunResult } from 'claude-code'

import type { BackgroundTask, Board, GitHub, Lane, Piece, SprintFile, StatusFile, Subagent } from '../types'
import type { Factory } from '../hooks/factory'
import { changes, drawsAgain, fetchGitHub, paneOf, reposOf } from '../hooks/board'
import { mergedArgs } from '../hooks/sprint'

const NOW = 1_800_000_000_000

const LONG_TITLE = `feat: ${'A'.repeat(74)}`
const LOGIN_TITLE = 'feat: add the login page and its tests'
const LANE_NAMES = ['Orchestrator', 'Adviser', 'Worker-1', 'Worker-2', 'Worker-3', 'Reviewer']
const REPOS = ['acme/web', 'acme/docs', 'acme/api']
const FACTORY_DIR = 'C:/work/projects/.factory'
const CONFIG_PATH = `${FACTORY_DIR}/config.json`
const CONFIG = JSON.stringify({ workers: ['Worker-1', 'Worker-2', 'Worker-3'], board: { repos: ['acme/web'] } })
const asWritten = (path: string) => path.replaceAll('\\', '/').replace(/^.+(?=C:\/)/, '')

const STATUS: Extract<StatusFile, { kind: 'read' }> = {
  kind: 'read',
  updatedAt: NOW - 60_000,
  slot: { holder: 'Worker-2', what: '#52 merge run' },
  queue: [
    { holder: 'Worker-2', what: '#54 merge run' },
    { holder: 'Worker-1', what: '#51 merge run' },
  ],
}

const local = (name: string, published: string | null): Piece => ({ name, wave: 1, repo: 'prototype', branch: `feat/${name}`, published })
const onGitHub = (name: string, branch: string): Piece => ({ name, wave: 2, repo: 'acme/web', branch, published: null })

const SPRINT: Extract<SprintFile, { kind: 'read' }> = {
  kind: 'read',
  name: 'Example sprint',
  pieces: [
    ...['Header', 'Footer', 'Menu', 'Cart', 'Checkout'].map(name => local(name, '2026-11-17')),
    onGitHub('Profile', 'feat/profile'),
    onGitHub('Login', 'feat/login-page'),
    onGitHub('Search', 'feat/search'),
  ],
  skipped: 0,
}

const BOARD: Board = {
  laneNames: LANE_NAMES,
  lanes: [
    { name: 'Worker-2', state: 'busy', task: 'add the login page', now: 'npx vitest run', branch: 'feat/login-page', pr: 57, prRepo: 'acme/web', ctx: 61, lastSeen: NOW - 2000 },
    { name: 'Worker-3', state: 'waiting', task: 'Search', now: 'done', branch: '', pr: null, ctx: 52, lastSeen: NOW - 5000 },
  ],
  registry: [
    { sessionId: 'session-2', name: 'Worker-2', status: 'busy', updatedAt: NOW - 2000 },
    { sessionId: 'session-3', name: 'Worker-3', status: 'idle', updatedAt: NOW - 5000 },
  ],
  github: {
    repos: REPOS,
    prs: [
      { repo: 'acme/web', number: 57, title: LOGIN_TITLE, branch: 'feat/login-page', isDraft: false },
      { repo: 'acme/web', number: 58, title: LONG_TITLE, branch: 'feat/long', isDraft: false },
      { repo: 'acme/api', number: 27, title: 'feat: Search', branch: 'feat/search', isDraft: true },
    ],
    merged: [{ repo: 'acme/web', number: 53, branch: 'feat/profile' }],
    checkedAt: NOW,
  },
  status: STATUS,
  sprint: SPRINT,
  ramMb: 4200,
  recent: [{ at: NOW - 60_000, lane: 'Worker-2', text: 'opened PR #57' }],
  refreshedAt: NOW,
}

const PANE = {
  plugin: 'software-factory-board',
  component: 'Pane',
  requestId: 'factory',
  props: { title: 'Factory', isFocused: false, bodyColumns: 49, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const

const processRun = (stdout: string, exitCode = 0): ProcessRunResult => ({
  exitCode,
  stdout,
  stderr: '',
  isStdoutTruncated: false,
  isStderrTruncated: false,
})

const listed = (prs: Record<string, unknown>[]): ProcessRunResult => processRun(JSON.stringify(prs))

const githubAnswering = (answer: (repo: string, state: string) => ProcessRunResult, calls: string[][] = []) =>
  ({
    process: {
      run: async (argv: readonly string[]) => {
        calls.push([...argv])
        return answer(argv[argv.indexOf('--repo') + 1] ?? '', argv[argv.indexOf('--state') + 1] ?? '')
      },
    },
    clock: { now: async () => NOW },
  }) as unknown as EngineInterface

test('the board draws six lanes, the sprint and the slot, and the open PRs', async ($, on) => {
  on('state.get', () => ({ value: { value: BOARD, version: 1 } }))
  on('clock.now', () => ({ value: NOW }))

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const text = async (pattern: RegExp) => (await ui.find({ type: 'Text', text: pattern }))?.text
    expect(await text(/^ORCHESTRATOR$/)).toBe('ORCHESTRATOR')
    expect(await text(/^ADVISER$/)).toBe('ADVISER')
    expect(await text(/^REVIEWER$/)).toBe('REVIEWER')
    expect(await text(/^WORKER-4$/)).toBe(undefined)
    expect(await text(/not running/)).toBe('not running')
    expect(await text(/^WORKER-2$/)).toBe('WORKER-2')
    expect(await text(/waiting/)).toBe('⚠ waiting')
    expect(await text(/^Example sprint/)).toBe('Example sprint · 6 of 8 done')
    expect(await text(/^slot:/)).toBe('slot: Worker-2 · #52 merge run')
    expect(await text(/^next:/)).toBe('next: Worker-2 #54 merge run, Worker-1 #51 merge run')
    expect(await text(/^RAM/)).toBe('RAM 4.1 GB free')
    expect(await text(/^PR #57$/)).toBe('PR #57')
    expect(await text(/^open$/)).toBe('open')
    expect(await text(/^OPEN PRS$/)).toBe('OPEN PRS')
    expect(await text(/^web #57 · /)).toBe('web #57 · feat: add the login page and its t…')
    expect(await text(/^api #27 draft · /)).toBe('api #27 draft · feat: Search')
    const long = await text(/^web #58 · /)
    expect(long?.endsWith('…')).toBe(true)
    expect(long!.length <= PANE.props.bodyColumns - 4).toBe(true)
    expect(await text(/CI|site/)).toBe(undefined)
    await ui.unmount()
  }
})

test('says how old the status is when it is stale', async ($, on) => {
  on('state.get', () => ({ value: { value: { ...BOARD, status: { ...STATUS, updatedAt: NOW - 42 * 60_000 } }, version: 1 } }))
  on('clock.now', () => ({ value: NOW }))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^⚠ Status/ }))?.text).toBe('⚠ Status is from 42 min ago')
  expect((await ui.find({ type: 'Text', text: /^Example sprint/ }))?.text).toBe('Example sprint · 6 of 8 done')
  await ui.unmount()
})

test("says so when the status file is missing or can't be read", async ($, on) => {
  let status: StatusFile = { kind: 'missing' }
  on('state.get', () => ({ value: { value: { ...BOARD, status }, version: 1 } }))
  on('clock.now', () => ({ value: NOW }))

  const missing = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await missing.find({ type: 'Text', text: /status file/ }))?.text).toBe('No status file yet.')
  expect((await missing.find({ type: 'Text', text: /^WORKER-2$/ }))?.text).toBe('WORKER-2')
  expect(await missing.find({ type: 'Text', text: /^slot:/ })).toBe(undefined)
  await missing.unmount()

  status = { kind: 'unreadable' }
  const unreadable = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await unreadable.find({ type: 'Text', text: /status file/ }))?.text).toBe("The status file can't be read.")
  expect((await unreadable.find({ type: 'Text', text: /^WORKER-2$/ }))?.text).toBe('WORKER-2')
  await unreadable.unmount()
})

test('a stale status dims the slot and the queue, not the sprint, which comes from sprint.json', async () => {
  const stale: Board = { ...BOARD, status: { ...STATUS, updatedAt: NOW - 42 * 60_000 } }

  expect(paneOf(stale, NOW).header).toEqual([
    { text: '⚠ Status is from 42 min ago', color: 'warning' },
    { text: 'Example sprint · 6 of 8 done' },
    { text: 'slot: Worker-2 · #52 merge run', dim: true },
    { text: 'next: Worker-2 #54 merge run, Worker-1 #51 merge run', dim: true },
  ])
})

test('the sprint counts follow the lanes and GitHub: a merge adds one done', async () => {
  const merged: Board = { ...BOARD, github: { ...BOARD.github!, merged: [...BOARD.github!.merged, { repo: 'acme/web', number: 57, branch: 'feat/login-page' }] } }

  expect(paneOf(merged, NOW).header[0]).toEqual({ text: 'Example sprint · 7 of 8 done' })
  expect(paneOf({ ...BOARD, github: null }, NOW).header[0]).toEqual({ text: 'Example sprint · 5 of 8 done' })
})

test("says so when the sprint file is missing or can't be read, and how many pieces it skipped", async () => {
  const headerOf = (sprint: SprintFile) => paneOf({ ...BOARD, sprint }, NOW).header.slice(0, 2)

  expect(headerOf({ kind: 'missing' })).toEqual([{ text: 'No sprint file yet.', dim: true }, { text: 'slot: Worker-2 · #52 merge run', dim: false }])
  expect(headerOf({ kind: 'unreadable' })).toEqual([{ text: "The sprint file can't be read.", color: 'warning' }, { text: 'slot: Worker-2 · #52 merge run', dim: false }])
  expect(headerOf({ ...SPRINT, skipped: 1 })).toEqual([{ text: 'Example sprint · 6 of 8 done' }, { text: "1 piece can't be read.", color: 'warning' }])
  expect(headerOf({ ...SPRINT, skipped: 2 })[1]).toEqual({ text: "2 pieces can't be read.", color: 'warning' })
})

test('says the slot is free and leaves the queue line out', async ($, on) => {
  on('state.get', () => ({ value: { value: { ...BOARD, status: { ...STATUS, slot: null, queue: [] } }, version: 1 } }))
  on('clock.now', () => ({ value: NOW }))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^slot:/ }))?.text).toBe('slot: free')
  expect(await ui.find({ type: 'Text', text: /^next:/ })).toBe(undefined)
  await ui.unmount()
})

test('Recent names a new PR, a question, and a PR that left the open list with its repo', async () => {
  const before: Board = { ...BOARD, lanes: [{ ...BOARD.lanes[0]!, pr: null }, { ...BOARD.lanes[1]!, state: 'busy' }] }
  const after: Board = { ...BOARD, github: { ...BOARD.github!, prs: BOARD.github!.prs.filter(pr => pr.number !== 57) } }
  expect(changes(before, after, NOW).map(e => `${e.lane}: ${e.text}`)).toEqual([
    'Worker-2: opened PR #57',
    'Worker-3: asked a question',
    'GitHub: web #57 merged or closed',
  ])
})

const workerTwoCard = (laneFields: Partial<Lane>, githubFields: Partial<GitHub>) =>
  paneOf(
    {
      ...BOARD,
      lanes: BOARD.lanes.map(lane => (lane.name === 'Worker-2' ? { ...lane, ...laneFields } : lane)),
      github: { ...BOARD.github!, ...githubFields },
    },
    NOW,
  ).lanes.find(lane => lane.name === 'Worker-2')

test('a PR in neither the open nor the merged list shows its number and no label', async () => {
  const card = workerTwoCard({}, { prs: [], merged: [] })

  expect(card?.pr).toBe('PR #57')
  expect(card?.prState).toBe(null)
  expect(card?.merged).toBe(false)
})

test('a merged PR shows merged', async ($, on) => {
  const merged = [{ repo: 'acme/web', number: 57, branch: 'feat/login-page' }]
  const card = workerTwoCard({}, { prs: [], merged })

  expect(card?.pr).toBe('PR #57')
  expect(card?.prState).toBe(null)
  expect(card?.merged).toBe(true)

  on('state.get', () => ({ value: { value: { ...BOARD, github: { ...BOARD.github!, prs: [], merged } }, version: 1 } }))
  on('clock.now', () => ({ value: NOW }))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^merged$/ }))?.text).toBe('merged')
  expect(await ui.find({ type: 'Text', text: /merged or closed/ })).toBe(undefined)
  await ui.unmount()
})

test('the same number merged in another repo shows no label', async () => {
  const card = workerTwoCard({}, { prs: [], merged: [{ repo: 'acme/api', number: 57, branch: 'feat/login-page' }] })

  expect(card?.merged).toBe(false)
})

test('a merged PR whose repo the lane does not know shows no label', async () => {
  const card = workerTwoCard({ prRepo: null }, { prs: [], merged: [{ repo: 'acme/web', number: 57, branch: 'feat/login-page' }] })

  expect(card?.pr).toBe('PR #57')
  expect(card?.merged).toBe(false)
})

test('a lane whose branch has an open PR shows that one, not the merged PR it recorded', async () => {
  const card = workerTwoCard({ pr: 53 }, {})

  expect(card?.pr).toBe('PR #57')
  expect(card?.prState).toBe('open')
  expect(card?.merged).toBe(false)
})

test('Recent says nothing about a PR whose repo is no longer read', async () => {
  const after: Board = { ...BOARD, github: { ...BOARD.github!, repos: ['acme/api'], prs: BOARD.github!.prs.filter(pr => pr.repo === 'acme/api') } }

  expect(changes(BOARD, after, NOW)).toEqual([])
})

test('reads the open PRs of the given repos, in repo order and then by number', async () => {
  const engine = githubAnswering(repo => {
    if (repo === 'acme/web') return listed([{ number: 57, title: 'feat: add the login page', headRefName: 'feat/login-page', isDraft: false }, { number: 53, title: 'feat: Profile', headRefName: 'feat/profile', isDraft: false }])
    if (repo === 'acme/api') return listed([{ number: 27, title: 'feat: Search', headRefName: 'feat/search', isDraft: true }])
    return listed([])
  })

  const github = await fetchGitHub(engine, REPOS)

  expect(github?.prs.map(pr => `${pr.repo} #${pr.number}${pr.isDraft ? ' draft' : ''} ${pr.branch}`)).toEqual([
    'acme/web #53 feat/profile',
    'acme/web #57 feat/login-page',
    'acme/api #27 draft feat/search',
  ])
  expect(github?.checkedAt).toBe(NOW)
})

test("reads no PRs at all when one repo can't be read", async () => {
  const engine = githubAnswering(repo =>
    repo === 'acme/docs' ? { ...listed([]), exitCode: 1, stderr: 'HTTP 502' } : listed([{ number: 57, title: 'feat: add the login page', headRefName: 'feat/login-page', isDraft: false }]),
  )

  expect(await fetchGitHub(engine, REPOS)).toBe(null)
  expect(await fetchGitHub(githubAnswering(() => listed([])), REPOS)).toEqual({ repos: REPOS, prs: [], merged: [], checkedAt: NOW })
})

test('reads the merged PRs of the given repos with their branches, through the arguments the terminal uses', async () => {
  const calls: string[][] = []
  const engine = githubAnswering((repo, state) => {
    if (state === 'merged' && repo === 'acme/web') {
      return listed([
        { number: 116, title: 'feat: add the login page', mergedAt: '2026-12-07T04:40:00Z', headRefName: 'feat/login-page' },
        { number: 115, title: 'feat: Cart', mergedAt: '2026-12-06T09:00:00Z', headRefName: 'feat/cart' },
      ])
    }
    if (state === 'merged' && repo === 'acme/api') return listed([{ number: 46, title: 'feat: Profile', mergedAt: '2026-12-04T03:00:00Z', headRefName: 'feat/profile' }])
    return listed([])
  }, calls)

  const github = await fetchGitHub(engine, REPOS)

  expect(github?.merged).toEqual([
    { repo: 'acme/web', number: 116, branch: 'feat/login-page' },
    { repo: 'acme/web', number: 115, branch: 'feat/cart' },
    { repo: 'acme/api', number: 46, branch: 'feat/profile' },
  ])
  expect(calls.filter(argv => argv.includes('merged'))).toEqual(REPOS.map(repo => ['gh', ...mergedArgs(repo)]))
})

test("reads no PRs at all when one repo's merged list can't be read", async () => {
  const engine = githubAnswering((repo, state) => (state === 'merged' && repo === 'acme/api' ? { ...listed([]), exitCode: 1, stderr: 'HTTP 502' } : listed([])))

  expect(await fetchGitHub(engine, REPOS)).toBe(null)
})

test('repos are the config\'s plus the sprint\'s', async () => {
  const factory: Factory = { dir: FACTORY_DIR, lanes: [], repos: ['acme/web'], port: 4317 }
  const piece = (repo: string): Piece => ({ name: 'Search', wave: 1, repo, branch: 'feat/search', published: null })
  const sprint: SprintFile = { kind: 'read', name: 'Example sprint', pieces: [piece('acme/api'), piece('acme/web'), piece('prototype')], skipped: 0 }

  expect(reposOf(factory, sprint)).toEqual(['acme/web', 'acme/api'])
  expect(reposOf(factory, { kind: 'missing' })).toEqual(['acme/web'])
})

const QUIET: Board = { ...BOARD, lanes: BOARD.lanes.map(lane => ({ ...lane, lastSeen: NOW - 30 * 60_000 })) }
const readAgainAt = (at: number, fields: Partial<Board> = {}): Board => ({ ...QUIET, refreshedAt: at, ...fields })

test('the pane draws again only when what it shows changes', async () => {
  const drawn = paneOf(QUIET, NOW)
  const later = NOW + 3_000

  expect(drawsAgain(drawn, readAgainAt(later), later)).toBe(false)
  expect(drawsAgain(drawn, readAgainAt(later, { lanes: [{ ...QUIET.lanes[0]!, task: 'add the search box' }, QUIET.lanes[1]!] }), later)).toBe(true)
  expect(drawsAgain(drawn, readAgainAt(later, { github: { ...BOARD.github!, prs: BOARD.github!.prs.filter(pr => pr.number !== 27) } }), later)).toBe(true)
  expect(drawsAgain(drawn, readAgainAt(later, { ramMb: 3000 }), later)).toBe(true)
  expect(drawsAgain(null, QUIET, NOW)).toBe(true)
})

test('an age that steps is a change: a lane seen seconds ago, or a minute later', async () => {
  expect(drawsAgain(paneOf(BOARD, NOW), { ...BOARD, refreshedAt: NOW + 3_000 }, NOW + 3_000)).toBe(true)
  expect(drawsAgain(paneOf(QUIET, NOW), readAgainAt(NOW + 31_000), NOW + 31_000)).toBe(true)
})

test('"updated" counts from the last read, which may be later than the last write', async () => {
  expect(paneOf(QUIET, NOW + 40_000).updated).toBe('updated 40 s ago')
  expect(paneOf(QUIET, NOW + 40_000, NOW + 39_000).updated).toBe('updated 1 s ago')
  expect(paneOf({ ...QUIET, refreshedAt: 0 }, NOW).updated).toBe('loading…')
})

test('the pane lists lanes in config order', async () => {
  const three: Board = { ...BOARD, laneNames: LANE_NAMES }
  const one: Board = { ...BOARD, laneNames: ['Orchestrator', 'Adviser', 'Worker-1', 'Reviewer'] }

  expect(paneOf(three, NOW).lanes.map(lane => lane.name)).toEqual(LANE_NAMES)
  expect(paneOf(one, NOW).lanes.map(lane => lane.name)).toEqual(['Orchestrator', 'Adviser', 'Worker-1', 'Reviewer'])
})

test('with no factory the pane says FACTORY_DIR is not set', async ($, on) => {
  const noFactory: Board = { ...BOARD, laneNames: null }
  expect(paneOf(noFactory, NOW)).toEqual({
    updated: '',
    header: [{ text: 'FACTORY_DIR is not set. Run npm run setup in your projects folder.', color: 'warning' }],
    ram: '',
    lanes: [],
    prs: null,
    recent: [],
  })

  on('state.get', () => ({ value: { value: noFactory, version: 1 } }))
  on('clock.now', () => ({ value: NOW }))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /FACTORY_DIR/ }))?.text).toBe('FACTORY_DIR is not set. Run npm run setup in your projects folder.')
  expect(await ui.find({ type: 'Text', text: /^OPEN PRS$/ })).toBe(undefined)
  expect(await ui.find({ type: 'Text', text: /^RECENT$/ })).toBe(undefined)
  await ui.unmount()
})

const RUNNING_MONITOR: BackgroundTask = { id: 'monitor-1', kind: 'monitor', what: 'web main CI', startedAt: NOW - 120_000 }
const RUNNING_SHELL: BackgroundTask = { id: 'shell-1', kind: 'shell', what: 'Wait for the deploy', startedAt: NOW - 30_000 }
const RUNNING_WORKFLOW: BackgroundTask = { id: 'workflow-1', kind: 'workflow', what: 'web release', startedAt: NOW - 180_000 }
const SECOND_SHELL: BackgroundTask = { id: 'shell-2', kind: 'shell', what: 'Run the tests', startedAt: NOW - 45_000 }
const RUNNING_SUBAGENT: Subagent = { id: 'agent-9', type: 'builder', model: null, what: 'Fix one load failure', startedAt: NOW - 120_000 }
const workerThreeOf = (board: Board) => paneOf(board, NOW).lanes.find(lane => lane.name === 'Worker-3')
const WORKER_3 = BOARD.lanes[1]!

test('a lane with a running monitor reads now: monitoring, with the monitor in blue under its step', async () => {
  const watching: Board = { ...BOARD, lanes: [{ ...WORKER_3, state: 'idle', now: 'monitoring', background: [RUNNING_MONITOR] }] }

  expect(workerThreeOf(watching)?.step).toBe('now: monitoring · 5 s ago')
  expect(workerThreeOf(watching)?.background).toEqual([{ text: '● monitor · web main CI · 2 min ago', color: '#3B78FF' }])
})

test('a lane with a running shell reads now: in background, with the shell in blue under its step', async () => {
  const shelling: Board = { ...BOARD, lanes: [{ ...WORKER_3, state: 'idle', now: 'done', background: [RUNNING_SHELL] }] }

  expect(workerThreeOf(shelling)?.step).toBe('now: in background · 5 s ago')
  expect(workerThreeOf(shelling)?.background).toEqual([{ text: '● shell · Wait for the deploy · 30 s ago', color: '#3B78FF' }])
})

test('a lane with a monitor and a workflow running draws one line per task under the running pill', async () => {
  const both: Board = { ...BOARD, lanes: [{ ...WORKER_3, state: 'idle', now: 'done', background: [RUNNING_MONITOR, RUNNING_WORKFLOW] }] }

  expect(workerThreeOf(both)?.pill).toEqual({ text: '● running', color: '#3B78FF' })
  expect(workerThreeOf(both)?.step).toBe('now: in background · 5 s ago')
  expect(workerThreeOf(both)?.background).toEqual([
    { text: '● monitor · web main CI · 2 min ago', color: '#3B78FF' },
    { text: '● workflow · web release · 3 min ago', color: '#3B78FF' },
  ])
})

test('a busy lane with a running shell keeps its own step and still draws the shell in blue', async () => {
  const busy: Board = { ...BOARD, lanes: [{ ...WORKER_3, state: 'busy', now: 'npx vitest run', background: [RUNNING_SHELL] }] }

  expect(workerThreeOf(busy)?.step).toBe('now: npx vitest run · 5 s ago')
  expect(workerThreeOf(busy)?.background).toEqual([{ text: '● shell · Wait for the deploy · 30 s ago', color: '#3B78FF' }])
})

test('a lane without running background tasks has no task line and keeps its step', async () => {
  expect(workerThreeOf(BOARD)?.step).toBe('now: done · 5 s ago')
  expect(workerThreeOf(BOARD)?.background).toEqual([])
})

test('a background task on a lane not seen for an hour is not drawn, and the step keeps its usual prefix', async () => {
  const stale = { ...WORKER_3, state: 'idle' as const, now: 'monitoring', lastSeen: NOW - 61 * 60_000 }
  const withTask = workerThreeOf({ ...BOARD, lanes: [{ ...stale, background: [RUNNING_MONITOR] }] })
  const withoutTask = workerThreeOf({ ...BOARD, lanes: [stale] })

  expect(withTask?.background).toEqual([])
  expect(withTask?.step).toBe(withoutTask?.step)
  expect(withTask?.step.startsWith('now: monitoring')).toBe(false)
})

test('an offline lane draws no task and keeps its usual step', async () => {
  const offline: Board = { ...BOARD, registry: [], lanes: [{ ...WORKER_3, state: 'idle', now: 'monitoring', background: [RUNNING_MONITOR] }] }
  const withoutTask: Board = { ...offline, lanes: [{ ...WORKER_3, state: 'idle', now: 'monitoring' }] }

  expect(workerThreeOf(offline)?.background).toEqual([])
  expect(workerThreeOf(offline)?.step).toBe(workerThreeOf(withoutTask)?.step)
})

test('an idle lane with a running subagent reads running, with the step waiting on subagents and its row in blue', async () => {
  const delegating: Board = { ...BOARD, lanes: [{ ...WORKER_3, state: 'idle', now: 'done', subagents: [RUNNING_SUBAGENT] }] }

  expect(workerThreeOf(delegating)?.pill).toEqual({ text: '● running', color: '#3B78FF' })
  expect(workerThreeOf(delegating)?.step).toBe('now: waiting on subagents · 5 s ago')
  expect(workerThreeOf(delegating)?.background).toEqual([{ text: '● builder · Fix one load failure · 2 min ago', color: '#3B78FF' }])
})

test('a lane with a subagent and two shells draws three blue rows, the subagent first', async () => {
  const mixed: Board = { ...BOARD, lanes: [{ ...WORKER_3, state: 'idle', now: 'done', subagents: [RUNNING_SUBAGENT], background: [RUNNING_SHELL, SECOND_SHELL] }] }

  expect(workerThreeOf(mixed)?.background).toEqual([
    { text: '● builder · Fix one load failure · 2 min ago', color: '#3B78FF' },
    { text: '● shell · Wait for the deploy · 30 s ago', color: '#3B78FF' },
    { text: '● shell · Run the tests · 45 s ago', color: '#3B78FF' },
  ])
})

test('a subagent on a lane not seen for an hour is not drawn, and the lane reads idle', async () => {
  const stale: Board = { ...BOARD, lanes: [{ ...WORKER_3, state: 'idle', now: 'done', lastSeen: NOW - 61 * 60_000, subagents: [RUNNING_SUBAGENT] }] }

  expect(workerThreeOf(stale)?.pill).toEqual({ text: '○ idle', color: 'inactive' })
  expect(workerThreeOf(stale)?.background).toEqual([])
})

test('the board shows a running monitor and shell under their lane', async ($, on) => {
  on('state.get', () => ({ value: { value: { ...BOARD, lanes: [{ ...WORKER_3, state: 'idle' as const, now: 'done', background: [RUNNING_MONITOR, RUNNING_SHELL] }] }, version: 1 } }))
  on('clock.now', () => ({ value: NOW }))

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^● running$/ }))?.text).toBe('● running')
  expect((await ui.find({ type: 'Text', text: /^● monitor/ }))?.text).toBe('● monitor · web main CI · 2 min ago')
  expect((await ui.find({ type: 'Text', text: /^● shell/ }))?.text).toBe('● shell · Wait for the deploy · 30 s ago')
  expect((await ui.find({ type: 'Text', text: /^now: in background/ }))?.text).toBe('now: in background · 5 s ago')
  await ui.unmount()
})

const OPEN_BOARD = { command: 'factory', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } } as const

const processAnswering = (on: On, settings: { platform: 'macos' | 'windows' }, env: Record<string, string>, files: Record<string, string>, calls: string[][] = []) => {
  on('env.get', (_$, e) => ({ value: env[e.name] }))
  on('fs.read', (_$, e) => ({ value: files[asWritten(e.path)] ?? '' }))
  on('fs.list', () => ({ value: [] }))
  on('session.info', () => ({ value: { transcriptPath: '', platform: settings.platform } }))
  on('process.run', (_$, e) => {
    calls.push([...e.argv])
    return { value: e.argv[0] === 'powershell' ? processRun('4194304\n') : processRun('[]') }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.log', () => ({ value: undefined }))
}

test('RAM is read only on windows', async ($, on) => {
  const settings = { platform: 'macos' as 'macos' | 'windows' }
  const calls: string[][] = []
  processAnswering(on, settings, { FACTORY_DIR }, { [CONFIG_PATH]: CONFIG }, calls)
  const clock = mock.clock(on)

  await $.command.run(OPEN_BOARD)
  await clock.advance(61_000)

  const macosPane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await macosPane.find({ type: 'Text', text: /^RAM/ })).toBe(undefined)
  await macosPane.unmount()
  expect(calls.some(argv => argv[0] === 'powershell')).toBe(false)

  settings.platform = 'windows'
  await clock.advance(61_000)

  expect(calls.some(argv => argv[0] === 'powershell')).toBe(true)
  const windowsPane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await windowsPane.find({ type: 'Text', text: /^RAM/ }))?.text).toBe('RAM 4.0 GB free')
  await windowsPane.unmount()
})

test('/factory reads the config each time it opens', async ($, on) => {
  const env: Record<string, string> = {}
  processAnswering(on, { platform: 'macos' }, env, { [CONFIG_PATH]: CONFIG })
  const clock = mock.clock(on)

  await $.command.run(OPEN_BOARD)
  await clock.settle()
  const unconfigured = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await unconfigured.find({ type: 'Text', text: /^FACTORY_DIR is not set/ }))?.text).toBe('FACTORY_DIR is not set. Run npm run setup in your projects folder.')
  expect(await unconfigured.find({ type: 'Text', text: /^WORKER-1$/ })).toBe(undefined)
  await unconfigured.unmount()

  env.FACTORY_DIR = FACTORY_DIR
  await $.command.run(OPEN_BOARD)
  await clock.settle()
  const configured = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await configured.find({ type: 'Text', text: /^ORCHESTRATOR$/ }))?.text).toBe('ORCHESTRATOR')
  expect((await configured.find({ type: 'Text', text: /^ADVISER$/ }))?.text).toBe('ADVISER')
  expect((await configured.find({ type: 'Text', text: /^WORKER-1$/ }))?.text).toBe('WORKER-1')
  expect((await configured.find({ type: 'Text', text: /^WORKER-2$/ }))?.text).toBe('WORKER-2')
  expect((await configured.find({ type: 'Text', text: /^WORKER-3$/ }))?.text).toBe('WORKER-3')
  expect((await configured.find({ type: 'Text', text: /^REVIEWER$/ }))?.text).toBe('REVIEWER')
  expect(await configured.find({ type: 'Text', text: /^FACTORY_DIR/ })).toBe(undefined)
  await configured.unmount()
})

test("asks GitHub about the config's repos and the sprint's", async ($, on) => {
  const calls: string[][] = []
  const sprint = { name: 'Example sprint', pieces: [{ name: 'Search', wave: 1, repo: 'acme/api', branch: 'feat/search' }] }
  processAnswering(on, { platform: 'macos' }, { FACTORY_DIR }, { [CONFIG_PATH]: CONFIG, [`${FACTORY_DIR}/sprint.json`]: JSON.stringify(sprint) }, calls)
  const clock = mock.clock(on)

  await $.command.run(OPEN_BOARD)
  await clock.settle()

  expect(calls.filter(argv => argv.includes('open')).map(argv => argv[argv.indexOf('--repo') + 1])).toEqual(['acme/web', 'acme/api'])
})

test('the lanes are known at session start, before /factory runs', async ($, on) => {
  processAnswering(on, { platform: 'macos' }, { FACTORY_DIR }, { [CONFIG_PATH]: CONFIG })
  on('session.id', () => ({ value: 'session-1' }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'factory' } }))
  mock.clock(on)

  await $.session.start({ cwd: 'C:/work', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^WORKER-1$/ }))?.text).toBe('WORKER-1')
  expect((await ui.find({ type: 'Text', text: /^REVIEWER$/ }))?.text).toBe('REVIEWER')
  await ui.unmount()
})
