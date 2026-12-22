import assert from 'node:assert/strict'
import { test } from 'node:test'

import { laneOf } from '../../src/terminal/read.js'
import { viewOf } from '../../src/board/view.js'

process.env.TZ = 'UTC'

const LANES = ['Orchestrator', 'Adviser', 'Worker-1', 'Worker-2', 'Worker-3', 'Reviewer']
const WORKERS = LANES.slice(2, 5)
const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const NOW = Date.parse('2026-12-07T14:49:00Z')
const REPO = 'acme/web'
const READ_STATUS = { kind: 'read', updatedAt: NOW - MINUTE, slot: null, queue: [] }
const READ_SPRINT = { kind: 'read', name: 'Sprint 7', pieces: [], skipped: 0 }
const modelId = family => `claude-${family}-5-5`

const lane = (name, fields = {}) => ({
  name,
  view: 'idle',
  task: '',
  now: '',
  branch: '',
  pr: null,
  prRepo: null,
  ctx: null,
  lastSeen: NOW - 5 * MINUTE,
  subagents: [],
  background: [],
  ...fields,
})

const pr = (number, branch, title = 'feat(x): Something') => ({ repo: REPO, number, title, branch, isDraft: false })
const github = (open = [], merged = []) => ({ checkedAt: NOW, open, merged })
const offlineLane = name => lane(name, { view: 'offline', lastSeen: null })
const dataOf = ({ lanes = [], ...fields } = {}) => ({
  lanes: LANES.map(name => lanes.find(given => given.name === name) ?? offlineLane(name)),
  status: READ_STATUS,
  sprint: READ_SPRINT,
  github: null,
  notes: [],
  ramMb: 4000,
  workers: WORKERS,
  ...fields,
})
const sessionOf = (view, name) => view.sessions.find(session => session.name === name)
const branchPiece = (name, wave, branch) => ({ name, wave, repo: REPO, branch, published: null })
const publishedPiece = (name, wave) => ({ name, wave, repo: REPO, branch: `feat/${name}`, published: '2026-12-01T00:00:00Z' })

test('the sessions are the lanes of the data, in their order, and one with no lane file is offline', () => {
  const lanes = [lane('Orchestrator'), lane('Worker-2', { task: 'Settings page' }), lane('Worker-1', { task: 'Search box' }), offlineLane('Reviewer')]
  const view = viewOf({ ...dataOf(), lanes }, NOW)

  assert.deepEqual(
    view.sessions.map(({ name }) => name),
    ['Orchestrator', 'Worker-2', 'Worker-1', 'Reviewer'],
  )
  assert.deepEqual(sessionOf(view, 'Reviewer'), { name: 'Reviewer', icon: 'waiting', age: '—', ageTone: 'quiet', line: 'not running', tokens: '', subagents: [] })
  assert.equal(sessionOf(view, 'Worker-2').line, 'Settings page')
  assert.equal(sessionOf(view, 'Worker-1').line, 'Search box')
})

test('each lane view gives its icon: busy running, idle done, waiting waiting, silent silent, offline waiting', () => {
  const views = ['busy', 'idle', 'waiting', 'silent', 'offline']
  const lanes = views.map((state, index) => lane(LANES[index], { view: state }))

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.deepEqual(
    view.sessions.slice(0, 5).map(({ icon }) => icon),
    ['running', 'done', 'waiting', 'silent', 'waiting'],
  )
})

test("a silent session's age is alert and every other is quiet; the age is the time since the lane was last seen", () => {
  const view = viewOf(dataOf({ lanes: [lane('Worker-1', { view: 'silent', lastSeen: NOW - 12 * MINUTE }), lane('Worker-2', { view: 'busy', lastSeen: NOW - 30 * 1000 })] }), NOW)

  assert.equal(sessionOf(view, 'Worker-1').age, '12 min')
  assert.equal(sessionOf(view, 'Worker-1').ageTone, 'alert')
  assert.equal(sessionOf(view, 'Worker-2').age, 'now')
  assert.equal(sessionOf(view, 'Worker-2').ageTone, 'quiet')
})

test('a lane with an open PR shows #number and its short title', () => {
  const lanes = [lane('Worker-1', { view: 'busy', task: 'Search', branch: 'feat/search' })]
  const open = [pr(117, 'feat/search', 'feat(search): Global search, with filters')]

  const view = viewOf(dataOf({ lanes, github: github(open) }), NOW)

  assert.equal(sessionOf(view, 'Worker-1').line, '#117 Global search')
})

test('a lane whose PR is among the merged ones shows #number merged, and an open PR wins over it', () => {
  const merged = [pr(119, 'feat/old')]
  const mergedLane = lane('Worker-2', { task: 'Old task', pr: 119 })
  const bothLane = lane('Worker-3', { task: 'Task', branch: 'feat/new', pr: 120 })

  const view = viewOf(dataOf({ lanes: [mergedLane, bothLane], github: github([pr(121, 'feat/new', 'feat: New thing')], [pr(120, 'feat/new')]) }), NOW)
  const mergedView = viewOf(dataOf({ lanes: [mergedLane], github: github([], merged) }), NOW)

  assert.equal(sessionOf(mergedView, 'Worker-2').line, '#119 merged')
  assert.equal(sessionOf(view, 'Worker-3').line, '#121 New thing')
})

test('with no PR the line is the task, then no task yet, and not running for an offline lane; GitHub null falls back to the task', () => {
  const lanes = [
    lane('Worker-1', { task: 'Search', pr: 117 }),
    lane('Worker-2', { task: '' }),
    lane('Worker-3', { view: 'offline', task: 'Left over', pr: 5 }),
  ]

  const withGitHub = viewOf(dataOf({ lanes, github: github() }), NOW)
  const without = viewOf(dataOf({ lanes, github: null }), NOW)

  assert.equal(sessionOf(withGitHub, 'Worker-1').line, 'Search')
  assert.equal(sessionOf(withGitHub, 'Worker-2').line, 'no task yet')
  assert.equal(sessionOf(withGitHub, 'Worker-3').line, 'not running')
  assert.equal(sessionOf(without, 'Worker-1').line, 'Search')
})

test("a child shows its type, model name, the reviewed PR as #118 (Login page), and its age", () => {
  const subagent = { id: 'a7', type: 'pr-reviewer', model: modelId('opus'), what: 'PR #118 login page', startedAt: NOW - 3 * MINUTE }
  const lanes = [lane('Reviewer', { view: 'busy', subagents: [subagent] })]
  const open = [pr(118, 'feat/login', 'feat(login): Login page')]

  const view = viewOf(dataOf({ lanes, github: github(open) }), NOW)

  assert.deepEqual(sessionOf(view, 'Reviewer').subagents, [{ id: 'a7', type: 'pr-reviewer', model: 'Opus', line: '#118 (Login page)', age: '3 min' }])
})

test('a child with no known model shows a dash and its own what when GitHub is not read', () => {
  const subagent = { id: 'b2', type: 'pr-reviewer', model: null, what: 'PR #118 login page', startedAt: NOW - 2 * HOUR }
  const lanes = [lane('Reviewer', { view: 'busy', subagents: [subagent] })]

  const view = viewOf(dataOf({ lanes, github: null }), NOW)

  assert.deepEqual(sessionOf(view, 'Reviewer').subagents, [{ id: 'b2', type: 'pr-reviewer', model: '—', line: 'PR #118 login page', age: '2 h' }])
})

test('a builder child shows its piece and what it builds', () => {
  const subagent = { id: 'c1', type: 'builder', model: modelId('sonnet'), what: 'slice B', startedAt: NOW - 10 * MINUTE }
  const lanes = [lane('Worker-2', { view: 'busy', branch: 'feat/board-page', subagents: [subagent] })]

  const view = viewOf(dataOf({ lanes, github: github() }), NOW)

  assert.equal(sessionOf(view, 'Worker-2').subagents[0].line, 'Board page · slice B')
  assert.equal(sessionOf(view, 'Worker-2').subagents[0].model, 'Sonnet')
})

test('the slot and the queue read free and empty when nothing holds them', () => {
  const view = viewOf(dataOf(), NOW)

  assert.deepEqual(view.status, [
    { label: 'Slot', value: 'free', tone: 'plain' },
    { label: 'Queue', value: 'empty', tone: 'plain' },
  ])
})

test('a held slot reads holder · what, and the queue lists its holders', () => {
  const status = { ...READ_STATUS, slot: { holder: 'Worker-2', what: 'S6 make checks' }, queue: [{ holder: 'Worker-1', what: 'tests' }, { holder: 'Worker-3', what: '' }] }

  const view = viewOf(dataOf({ status }), NOW)

  assert.deepEqual(view.status, [
    { label: 'Slot', value: 'Worker-2 · S6 make checks', tone: 'plain' },
    { label: 'Queue', value: 'Worker-1, Worker-3', tone: 'plain' },
  ])
})

test('a held slot with no what reads the holder alone', () => {
  const view = viewOf(dataOf({ status: { ...READ_STATUS, slot: { holder: 'Worker-2', what: '' } } }), NOW)

  assert.equal(view.status[0].value, 'Worker-2')
})

test('a missing status file and an unreadable one each give one notice in place of Slot and Queue', () => {
  const missing = viewOf(dataOf({ status: { kind: 'missing' } }), NOW)
  const unreadable = viewOf(dataOf({ status: { kind: 'unreadable' } }), NOW)

  assert.deepEqual(missing.status, [{ label: '', value: 'No status file yet.', tone: 'quiet' }])
  assert.deepEqual(unreadable.status, [{ label: '', value: "The status file can't be read.", tone: 'warn' }])
})

test('a status over 30 minutes old adds a warn item first, and one under it adds nothing', () => {
  const stale = viewOf(dataOf({ status: { ...READ_STATUS, updatedAt: NOW - 2 * HOUR } }), NOW)
  const fresh = viewOf(dataOf({ status: { ...READ_STATUS, updatedAt: NOW - 29 * MINUTE } }), NOW)

  assert.deepEqual(stale.status[0], { label: '', value: '⚠ Status is from 2 h ago', tone: 'warn' })
  assert.deepEqual(
    stale.status.map(({ label }) => label),
    ['', 'Slot', 'Queue'],
  )
  assert.deepEqual(
    fresh.status.map(({ label }) => label),
    ['Slot', 'Queue'],
  )
})

test('the stamp is the local date and time: Mon 7 Dec, 14:49', () => {
  assert.equal(viewOf(dataOf(), NOW).stamp, 'Mon 7 Dec, 14:49')
  assert.equal(viewOf(dataOf(), Date.parse('2026-12-31T23:59:00Z')).stamp, 'Thu 31 Dec, 23:59')
})

test('8 of 9 done gives 88.9 and a line naming each piece that waits on a PR', () => {
  const pieces = [
    ...Array.from({ length: 8 }, (_, index) => publishedPiece(`Piece ${index + 1}`, 1)),
    { name: 'Release 0.6.0', wave: 2, repo: REPO, release: 113, published: null },
  ]

  const view = viewOf(dataOf({ sprint: { ...READ_SPRINT, name: 'Sprint 7', pieces }, github: github([pr(113, 'release-please--branches--main')]) }), NOW)

  assert.deepEqual(view.sprint, { name: 'Sprint 7', pct: 88.9, line: '8 of 9 done · Release 0.6.0 waits on #113' })
})

test('a sprint with every piece done is 100 and one with no pieces is 0', () => {
  const done = viewOf(dataOf({ sprint: { ...READ_SPRINT, pieces: [publishedPiece('A', 1)] } }), NOW)
  const none = viewOf(dataOf(), NOW)

  assert.equal(done.sprint.pct, 100)
  assert.equal(done.sprint.line, '1 of 1 done')
  assert.deepEqual(none.sprint, { name: 'Sprint 7', pct: 0, line: '0 of 0 done' })
})

test('a missing sprint file and an unreadable one give a notice in place of the sprint, and the board says why it has no pieces', () => {
  const missing = viewOf(dataOf({ sprint: { kind: 'missing' } }), NOW)
  const unreadable = viewOf(dataOf({ sprint: { kind: 'unreadable' } }), NOW)

  assert.deepEqual(missing.sprint, { notice: { text: 'No sprint file yet.', tone: 'quiet' } })
  assert.deepEqual(unreadable.sprint, { notice: { text: "The sprint file can't be read.", tone: 'warn' } })
  assert.deepEqual(missing.board, { counts: '', waves: [], notice: { text: 'No pieces in the sprint file yet.', tone: 'quiet' }, skipped: null })
  assert.deepEqual(unreadable.board, { counts: '', waves: [], notice: { text: "The sprint file can't be read.", tone: 'warn' }, skipped: null })
})

test('GitHub not read yet gives checking GitHub on a piece that waits; once read it gives waiting', () => {
  const sprint = { ...READ_SPRINT, pieces: [branchPiece('Search', 1, 'feat/search')] }

  const before = viewOf(dataOf({ sprint, github: null }), NOW)
  const after = viewOf(dataOf({ sprint, github: github() }), NOW)

  assert.equal(before.board.waves[0].pieces[0].status, 'checking GitHub')
  assert.equal(after.board.waves[0].pieces[0].status, 'waiting')
})

test('the board lists waves ascending, pieces in file order, with the counts words, icons and name tones', () => {
  const pieces = [branchPiece('Reports', 2, 'feat/reports'), publishedPiece('Login', 1), branchPiece('Search', 1, 'feat/search'), branchPiece('Export', 1, 'feat/export')]
  const lanes = [lane('Worker-1', { view: 'busy', branch: 'feat/search' })]
  const open = [pr(50, 'feat/export')]

  const view = viewOf(dataOf({ lanes, sprint: { ...READ_SPRINT, pieces }, github: github(open) }), NOW)

  assert.equal(view.board.counts, '1 done · 2 building · 1 to go')
  assert.equal(view.board.notice, null)
  assert.deepEqual(view.board.waves, [
    {
      title: 'Wave 1',
      pieces: [
        { name: 'Login', icon: 'done', nameTone: 'plain', status: 'published' },
        { name: 'Search', icon: 'running', nameTone: 'bright', status: 'Worker-1 · building' },
        { name: 'Export', icon: 'running', nameTone: 'bright', status: 'in review #50' },
      ],
    },
    { title: 'Wave 2', pieces: [{ name: 'Reports', icon: 'waiting', nameTone: 'bright', status: 'waiting' }] },
  ])
})

test('waves sort by number, not by text', () => {
  const pieces = [branchPiece('Late', 10, 'a'), branchPiece('Early', 2, 'b')]

  const view = viewOf(dataOf({ sprint: { ...READ_SPRINT, pieces }, github: github() }), NOW)

  assert.deepEqual(
    view.board.waves.map(({ title }) => title),
    ['Wave 2', 'Wave 10'],
  )
})

test("a piece the sprint file could not read gives one warn line, in the plural for more than one", () => {
  const one = viewOf(dataOf({ sprint: { ...READ_SPRINT, skipped: 1 } }), NOW)
  const two = viewOf(dataOf({ sprint: { ...READ_SPRINT, skipped: 2 } }), NOW)
  const none = viewOf(dataOf(), NOW)

  assert.deepEqual(one.board.skipped, { text: "1 piece can't be read.", tone: 'warn' })
  assert.deepEqual(two.board.skipped, { text: "2 pieces can't be read.", tone: 'warn' })
  assert.equal(none.board.skipped, null)
})

test("lanes built by read.js from a text holding a sessionId give a view with no sessionId, epoch time or other lane field", () => {
  const sessionId = '3f2a9c1e-aaaa-bbbb-cccc-ddddeeeeffff'
  const text = JSON.stringify({
    state: 'busy',
    task: 'Settings page',
    now: 'editing',
    branch: 'feat/settings',
    pr: 12,
    prRepo: REPO,
    ctx: 40,
    lastSeen: NOW - MINUTE,
    sessionId,
    subagents: [{ id: 'a7', type: 'builder', model: modelId('sonnet'), what: 'slice A', startedAt: NOW - 2 * MINUTE }],
  })
  const lanes = LANES.map(name => laneOf(name, text, NOW, LANES))

  const view = viewOf(dataOf({ lanes, github: github([pr(12, 'feat/settings')]) }), NOW)
  const json = JSON.stringify(view)

  assert.equal(json.includes('sessionId'), false)
  assert.equal(json.includes(sessionId), false)
  assert.equal(/\d{10,}/.test(json), false)
  assert.equal(json.includes('startedAt'), false)
  assert.equal(json.includes('lastSeen'), false)
  assert.deepEqual(Object.keys(view), ['stamp', 'status', 'workers', 'sprint', 'sessions', 'flow', 'reviewing', 'activity', 'recent', 'board'])
  assert.deepEqual(Object.keys(view.sessions[0]), ['name', 'icon', 'age', 'ageTone', 'line', 'tokens', 'subagents'])
  assert.deepEqual(Object.keys(view.sessions[0].subagents[0]), ['id', 'type', 'model', 'line', 'age'])
})

test('a session shows its context as tokens used of its window, and nothing when either is unknown or it is offline', () => {
  const lanes = [
    lane('Orchestrator', { tokens: 182_000, window: 1_000_000 }),
    lane('Adviser', { tokens: 1_250_000, window: 2_000_000 }),
    lane('Worker-1', { tokens: 640, window: 200_000 }),
    lane('Worker-2', { tokens: null, window: 200_000 }),
    lane('Worker-3', { view: 'offline', tokens: 90_000, window: 200_000 }),
  ]

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.deepEqual(
    view.sessions.map(({ tokens }) => tokens),
    ['182k / 1M', '1.3M / 2M', '640 / 200k', '', '', ''],
  )
})

test('view.workers lists the config\'s workers', () => {
  assert.deepEqual(viewOf({ ...dataOf(), workers: ['Ana-1', 'Ana-2'] }, NOW).workers, ['Ana-1', 'Ana-2'])
})

test('the view has no limits', () => {
  assert.equal(Object.hasOwn(viewOf(dataOf(), NOW), 'limits'), false)
})

test('a message between the Orchestrator and the Adviser in the last 10 seconds is the flow, the newest one winning', () => {
  const lanes = [
    lane('Orchestrator', { sent: { to: 'Adviser', at: NOW - 3_000 } }),
    lane('Adviser', { sent: { to: 'Orchestrator', at: NOW - 1_000 } }),
  ]

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.deepEqual(view.flow, { from: 'Adviser', to: 'Orchestrator', id: (NOW - 1_000).toString(36) })
})

test('no flow for a message older than 10 seconds or between any other two sessions', () => {
  const old = [lane('Orchestrator', { sent: { to: 'Adviser', at: NOW - 10_001 } })]
  const others = [lane('Adviser', { sent: { to: 'Worker-1', at: NOW } }), lane('Worker-2', { sent: { to: 'Adviser', at: NOW } })]

  assert.equal(viewOf(dataOf({ lanes: old }), NOW).flow, null)
  assert.equal(viewOf(dataOf({ lanes: others }), NOW).flow, null)
  assert.equal(viewOf(dataOf(), NOW).flow, null)
})

test('a pr-reviewer naming a worker\'s PR reviews with that worker, and an idle worker is not in reviewing', () => {
  const lanes = [
    lane('Reviewer', { view: 'busy', subagents: [{ id: 'r1', type: 'pr-reviewer', model: modelId('opus'), what: 'Review docs PR 47', startedAt: NOW - MINUTE }] }),
    lane('Worker-2', { view: 'idle' }),
    lane('Worker-3', { view: 'busy', pr: 47, prRepo: 'acme/docs' }),
  ]

  assert.deepEqual(viewOf(dataOf({ lanes }), NOW).reviewing, ['Worker-3'])
})

test('a pr-reviewer written as PR #118 reviews with the worker on PR 118', () => {
  const lanes = [
    lane('Reviewer', { view: 'busy', subagents: [{ id: 'r2', type: 'pr-reviewer', model: modelId('opus'), what: 'PR #118 login page', startedAt: NOW - MINUTE }] }),
    lane('Worker-1', { view: 'busy', pr: 118, prRepo: REPO }),
  ]

  assert.deepEqual(viewOf(dataOf({ lanes }), NOW).reviewing, ['Worker-1'])
})

test('two workers on the same PR number in different repos: only the one whose repo the review names', () => {
  const lanes = [
    lane('Reviewer', { view: 'busy', subagents: [{ id: 'r3', type: 'pr-reviewer', model: modelId('opus'), what: 'Review docs PR 47', startedAt: NOW - MINUTE }] }),
    lane('Worker-1', { view: 'busy', pr: 47, prRepo: 'acme/web' }),
    lane('Worker-3', { view: 'busy', pr: 47, prRepo: 'acme/docs' }),
  ]

  assert.deepEqual(viewOf(dataOf({ lanes }), NOW).reviewing, ['Worker-3'])
})

test('a pr-reviewer for a PR no worker has reviews nobody, even when a worker has messaged the Reviewer', () => {
  const lanes = [
    lane('Reviewer', { view: 'busy', subagents: [{ id: 'r4', type: 'pr-reviewer', model: modelId('opus'), what: 'Review dependabot PR 9', startedAt: NOW - MINUTE }] }),
    lane('Worker-2', { view: 'busy', pr: 47, prRepo: 'acme/docs', sent: { to: 'Reviewer', at: NOW - MINUTE } }),
  ]

  assert.deepEqual(viewOf(dataOf({ lanes }), NOW).reviewing, [])
})

test('reviewing uses the workers of the data', () => {
  const lanes = [
    lane('Orchestrator'),
    lane('Adviser'),
    lane('Builder-A', { view: 'busy', pr: 118, prRepo: REPO }),
    lane('Reviewer', { view: 'busy', subagents: [{ id: 'r5', type: 'pr-reviewer', model: modelId('opus'), what: 'PR #118 login page', startedAt: NOW - MINUTE }] }),
  ]

  assert.deepEqual(viewOf({ ...dataOf(), workers: ['Builder-A'], lanes }, NOW).reviewing, ['Builder-A'])
})

test('with no pr-reviewer, reviewing is the worker in the newest message between it and the Reviewer', () => {
  const between = (reviewerSent, workerSent) => viewOf(dataOf({ lanes: [lane('Reviewer', { sent: reviewerSent }), lane('Worker-2', { sent: workerSent })] }), NOW).reviewing

  assert.deepEqual(between({ to: 'Worker-3', at: NOW - MINUTE }, { to: 'Reviewer', at: NOW - 5 * MINUTE }), ['Worker-3'])
  assert.deepEqual(between({ to: 'Worker-3', at: NOW - 5 * MINUTE }, { to: 'Reviewer', at: NOW - MINUTE }), ['Worker-2'])
})

test('no pr-reviewer and no message between the Reviewer and a worker gives reviewing []', () => {
  const lanes = [
    lane('Reviewer', { view: 'busy', sent: { to: 'Adviser', at: NOW - MINUTE } }),
    lane('Worker-3', { view: 'busy', sent: { to: 'Adviser', at: NOW - MINUTE } }),
  ]

  assert.deepEqual(viewOf(dataOf({ lanes }), NOW).reviewing, [])
  assert.deepEqual(viewOf(dataOf(), NOW).reviewing, [])
})

test('a working session shows its current step on its row; thinking or idle shows its task', () => {
  const lanes = [
    lane('Worker-2', { view: 'busy', task: 'x7k2m9q4d', now: 'Re-run the four modules\' browser checks' }),
    lane('Worker-3', { view: 'busy', task: 'Build Reports', now: 'thinking' }),
    lane('Worker-1', { view: 'idle', task: 'Publish the page', now: 'done' }),
  ]

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.equal(sessionOf(view, 'Worker-2').line, 'Re-run the four modules\' browser checks')
  assert.equal(sessionOf(view, 'Worker-3').line, 'Build Reports')
  assert.equal(sessionOf(view, 'Worker-1').line, 'Publish the page')
})

test('activity lists each working session in the order of the lanes with its step, task, age and subagents', () => {
  const builder = { id: 'x1', type: 'builder', model: modelId('sonnet'), what: 'Overview module', startedAt: NOW - 3 * MINUTE }
  const lanes = [
    lane('Worker-3', { view: 'busy', task: 'Sign-up flow', now: 'thinking', lastSeen: NOW - 2 * MINUTE }),
    lane('Worker-2', { view: 'busy', task: 'Overview', now: 'Run the checks', lastSeen: NOW, subagents: [builder] }),
    lane('Worker-1', { view: 'idle', task: 'Done', now: 'done' }),
  ]

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.deepEqual(view.activity, [
    { name: 'Worker-2', step: 'Run the checks', task: 'Overview', age: 'now', subagents: [{ id: 'x1', type: 'builder', model: 'Sonnet', line: 'Overview module', age: '3 min' }] },
    { name: 'Worker-3', step: 'thinking', task: 'Sign-up flow', age: '2 min', subagents: [] },
  ])
})

test('activity also lists a session waiting on its subagents, idle or waiting, in the order of the lanes, and leaves out one with none', () => {
  const planner = { id: 'p1', type: 'plan-builder', model: modelId('opus'), what: 'Plan for lane start', startedAt: NOW - MINUTE }
  const builders = [
    { id: 'b1', type: 'builder', model: modelId('haiku'), what: 'Worker-1 builder 1', startedAt: NOW - 4 * MINUTE },
    { id: 'b2', type: 'builder', model: modelId('haiku'), what: 'Worker-1 builder 2', startedAt: NOW - 2 * MINUTE },
  ]
  const lanes = [
    lane('Adviser', { view: 'waiting', task: 'Plan the lane start', lastSeen: NOW - 3 * MINUTE, subagents: [planner] }),
    lane('Worker-1', { view: 'idle', task: 'Lane start', lastSeen: NOW - 2 * MINUTE, subagents: builders }),
    lane('Worker-2', { view: 'busy', task: 'Overview', now: 'Run the checks', lastSeen: NOW }),
    lane('Worker-3', { view: 'idle', task: 'Search box', lastSeen: NOW - 5 * MINUTE }),
  ]

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.deepEqual(view.activity, [
    { name: 'Adviser', step: 'waiting on subagents', task: 'Plan the lane start', age: '3 min', subagents: [{ id: 'p1', type: 'plan-builder', model: 'Opus', line: 'Plan for lane start', age: '1 min' }] },
    {
      name: 'Worker-1',
      step: 'waiting on subagents',
      task: 'Lane start',
      age: '2 min',
      subagents: [
        { id: 'b1', type: 'builder', model: 'Haiku', line: 'Worker-1 builder 1', age: '4 min' },
        { id: 'b2', type: 'builder', model: 'Haiku', line: 'Worker-1 builder 2', age: '2 min' },
      ],
    },
    { name: 'Worker-2', step: 'Run the checks', task: 'Overview', age: 'now', subagents: [] },
  ])
})

test('recent is the newest eight notes from the status file, newest first, with their age', () => {
  const notes = Array.from({ length: 10 }, (_, index) => ({ at: NOW - (index + 1) * MINUTE, who: 'Reviewer', what: `Merged #${index + 1}`, color: null }))

  const view = viewOf(dataOf({ notes: [...notes].reverse() }), NOW)

  assert.equal(view.recent.length, 8)
  assert.deepEqual(view.recent[0], { who: 'Reviewer', what: 'Merged #1', age: '1 min' })
  assert.deepEqual(view.recent[7], { who: 'Reviewer', what: 'Merged #8', age: '8 min' })
  assert.deepEqual(viewOf(dataOf(), NOW).recent, [])
})

const backgroundOf = (kind, what, startedAt = NOW - 4 * MINUTE) => ({ id: kind, kind, what, startedAt })
const backgroundChildOf = (kind, line, age) => ({ id: kind, type: kind, model: '', line, age, icon: 'background' })

test('a running session has the blue background icon, not done, with its background item as its child', () => {
  const lanes = [lane('Worker-1', { view: 'running', task: 'Search box', background: [backgroundOf('monitor', 'npm run dev')] })]

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.deepEqual(sessionOf(view, 'Worker-1'), {
    name: 'Worker-1',
    icon: 'background',
    age: '5 min',
    ageTone: 'quiet',
    line: 'Search box',
    tokens: '',
    subagents: [backgroundChildOf('monitor', 'npm run dev', '4 min')],
  })
})

test('a running session lists its shell and its workflow as children, each typed by its kind', () => {
  const lanes = [lane('Worker-2', { view: 'running', background: [backgroundOf('shell', 'tail the log'), backgroundOf('workflow', 'CI run 4411')] })]

  assert.deepEqual(sessionOf(viewOf(dataOf({ lanes }), NOW), 'Worker-2').subagents, [
    backgroundChildOf('shell', 'tail the log', '4 min'),
    backgroundChildOf('workflow', 'CI run 4411', '4 min'),
  ])
})

test('a busy session lists its subagents, then its background items, and keeps the running icon', () => {
  const explore = { id: 'e1', type: 'Explore', model: modelId('sonnet'), what: 'callers of createdDate', startedAt: NOW - 2 * MINUTE }
  const lanes = [lane('Worker-2', { view: 'busy', now: 'Run the checks', subagents: [explore], background: [backgroundOf('monitor', 'npm run dev')] })]

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.equal(sessionOf(view, 'Worker-2').icon, 'running')
  assert.deepEqual(sessionOf(view, 'Worker-2').subagents, [
    { id: 'e1', type: 'Explore', model: 'Sonnet', line: 'callers of createdDate', age: '2 min' },
    backgroundChildOf('monitor', 'npm run dev', '4 min'),
  ])
})

test('a running session with only a monitor is in the activity as monitoring, with the monitor as its child', () => {
  const lanes = [lane('Worker-3', { view: 'running', task: 'Search box', lastSeen: NOW - 2 * MINUTE, background: [backgroundOf('monitor', 'npm run dev')] })]

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.deepEqual(view.activity, [{ name: 'Worker-3', step: 'monitoring', task: 'Search box', age: '2 min', subagents: [backgroundChildOf('monitor', 'npm run dev', '4 min')] }])
})

test('a running session with a shell is in the activity in background, with each item as its child', () => {
  const lanes = [lane('Worker-3', { view: 'running', task: 'Search box', lastSeen: NOW - 2 * MINUTE, background: [backgroundOf('shell', 'tail the log'), backgroundOf('monitor', 'npm run dev')] })]

  assert.deepEqual(viewOf(dataOf({ lanes }), NOW).activity, [
    {
      name: 'Worker-3',
      step: 'in background',
      task: 'Search box',
      age: '2 min',
      subagents: [backgroundChildOf('shell', 'tail the log', '4 min'), backgroundChildOf('monitor', 'npm run dev', '4 min')],
    },
  ])
})

test('a waiting session with only a shell is in the activity in background, and keeps the waiting icon', () => {
  const lanes = [lane('Adviser', { view: 'waiting', task: 'Plan the lane start', lastSeen: NOW - 3 * MINUTE, background: [backgroundOf('shell', 'tail the log')] })]

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.equal(sessionOf(view, 'Adviser').icon, 'waiting')
  assert.equal(view.activity[0].step, 'in background')
})

test('a busy session with a background item keeps its busy step in the activity', () => {
  const lanes = [lane('Worker-2', { view: 'busy', task: 'Overview', now: 'Run the checks', lastSeen: NOW, background: [backgroundOf('monitor', 'npm run dev')] })]

  assert.deepEqual(viewOf(dataOf({ lanes }), NOW).activity, [
    { name: 'Worker-2', step: 'Run the checks', task: 'Overview', age: 'now', subagents: [backgroundChildOf('monitor', 'npm run dev', '4 min')] },
  ])
})

test('a waiting session with subagents and a background item is waiting on subagents, with both as children, and keeps the waiting icon', () => {
  const planner = { id: 'p1', type: 'plan-builder', model: modelId('opus'), what: 'Plan for lane start', startedAt: NOW - MINUTE }
  const lanes = [lane('Adviser', { view: 'waiting', task: 'Plan the lane start', lastSeen: NOW - 3 * MINUTE, subagents: [planner], background: [backgroundOf('monitor', 'npm run dev')] })]

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.equal(sessionOf(view, 'Adviser').icon, 'waiting')
  assert.deepEqual(view.activity, [
    {
      name: 'Adviser',
      step: 'waiting on subagents',
      task: 'Plan the lane start',
      age: '3 min',
      subagents: [
        { id: 'p1', type: 'plan-builder', model: 'Opus', line: 'Plan for lane start', age: '1 min' },
        backgroundChildOf('monitor', 'npm run dev', '4 min'),
      ],
    },
  ])
})

test('an idle lane file with a fresh background item reads as running, and as idle once the item is over an hour old', () => {
  const laneFileAt = lastSeen =>
    JSON.stringify({ name: 'Worker-3', state: 'idle', now: 'turn complete', task: 'Search box', lastSeen, background: [{ id: 'monitor', kind: 'monitor', what: 'npm run dev', startedAt: NOW - 4 * MINUTE }] })

  const fresh = viewOf(dataOf({ lanes: [laneOf('Worker-3', laneFileAt(NOW - MINUTE), NOW, LANES)] }), NOW)
  const stale = viewOf(dataOf({ lanes: [laneOf('Worker-3', laneFileAt(NOW - HOUR - 1), NOW, LANES)] }), NOW)

  assert.equal(sessionOf(fresh, 'Worker-3').icon, 'background')
  assert.equal(sessionOf(stale, 'Worker-3').icon, 'done')
})

test('a running lane with only a subagent gets the background icon and waits on subagents in the activity', () => {
  const builder = { id: 'b3', type: 'builder', model: modelId('haiku'), what: 'slice A', startedAt: NOW - MINUTE }
  const lanes = [lane('Worker-3', { view: 'running', task: 'Search box', lastSeen: NOW - 2 * MINUTE, subagents: [builder] })]

  const view = viewOf(dataOf({ lanes }), NOW)

  assert.equal(sessionOf(view, 'Worker-3').icon, 'background')
  assert.equal(view.activity[0].step, 'waiting on subagents')
})
