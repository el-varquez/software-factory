import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'

import { SILENT_MS } from '../../plugin/software-factory-board/hooks/lanes.ts'
import { ciOf, createGitHubReader, laneOf, nextLaneChangeOf, notesOf, readLocal, sprintReposOf, SUBAGENT_STALE_MS, watchedFoldersOf } from '../../src/terminal/read.js'

const LANES = ['Orchestrator', 'Adviser', 'Worker-1', 'Worker-2', 'Worker-3', 'Reviewer']
const NOW = Date.parse('2026-11-20T05:15:00Z')
const MINUTE = 60_000
const ZERO_TIME = '0001-01-01T00:00:00Z'
const WEB = 'acme/web'
const API = 'acme/api'
const DOCS = 'acme/docs'
const APP = 'acme/app'
const REPOS = [WEB, API, DOCS]

const laneFile = fields =>
  JSON.stringify({ name: 'Worker-1', state: 'busy', task: 'add the login page', now: 'make checks', branch: 'feat/login-page', pr: 69, prRepo: WEB, ctx: 41, tokens: 182_000, window: 1_000_000, lastSeen: NOW - 5_000, sent: { to: 'Adviser', at: NOW - 1_000 }, ...fields })
const subagent = fields => ({ id: 'a7', type: 'builder', model: 'model-a', what: 'slice B · login page', startedAt: NOW - 4 * MINUTE, ...fields })
const backgroundItem = fields => ({ id: 'b1', kind: 'monitor', what: 'npm run dev', startedAt: NOW - 4 * MINUTE, ...fields })
const statusFile = fields =>
  JSON.stringify({ updatedAt: '2026-11-20T05:15:00Z', slot: null, queue: [], ...fields })
const sprintText = JSON.stringify({ name: 'Example sprint', pieces: [{ name: 'add the login page', wave: 2, repo: WEB, branch: 'feat/login-page' }, { name: 'Bad', wave: 0 }] })
const note = fields => ({ at: '2026-11-20T07:02:00+02:00', who: 'Adviser', what: 'handed the login page to Worker-2', ...fields })
const check = fields => ({
  __typename: 'CheckRun',
  name: 'test',
  status: 'COMPLETED',
  conclusion: 'SUCCESS',
  startedAt: '2026-11-20T05:00:00Z',
  completedAt: '2026-11-20T05:01:30Z',
  workflowName: 'CI',
  ...fields,
})
const runningCheck = fields => check({ status: 'IN_PROGRESS', conclusion: '', completedAt: ZERO_TIME, ...fields })

describe('laneOf', () => {
  test('reads a busy lane file into its fields', () => {
    assert.deepEqual(laneOf('Worker-1', laneFile({ subagents: [subagent()] }), NOW, LANES), {
      name: 'Worker-1',
      view: 'busy',
      task: 'add the login page',
      now: 'make checks',
      branch: 'feat/login-page',
      pr: 69,
      prRepo: WEB,
      ctx: 41,
      tokens: 182_000,
      window: 1_000_000,
      lastSeen: NOW - 5_000,
      sent: { to: 'Adviser', at: NOW - 1_000 },
      subagents: [subagent()],
      background: [],
    })
  })

  test('a lane with no file is offline with empty fields', () => {
    assert.deepEqual(laneOf('Worker-2', undefined, NOW, LANES), {
      name: 'Worker-2',
      view: 'offline',
      task: '',
      now: '',
      branch: '',
      pr: null,
      prRepo: null,
      ctx: null,
      tokens: null,
      window: null,
      lastSeen: null,
      sent: null,
      subagents: [],
      background: [],
    })
  })

  test('a file that is not JSON, or not a JSON object, is offline', () => {
    for (const text of ['{"state":"busy"', '', '[]', '"busy"', 'null', '42']) {
      const lane = laneOf('Worker-3', text, NOW, LANES)
      assert.equal(lane.view, 'offline', text)
      assert.equal(lane.task, '', text)
      assert.equal(lane.lastSeen, null, text)
      assert.deepEqual(lane.subagents, [], text)
    }
  })

  test('a session that ended is offline and keeps its task and lastSeen', () => {
    const lane = laneOf('Worker-1', laneFile({ state: 'idle', now: 'session ended' }), NOW, LANES)
    assert.equal(lane.view, 'offline')
    assert.equal(lane.task, 'add the login page')
    assert.equal(lane.lastSeen, NOW - 5_000)
  })

  test('a busy lane unseen for over 10 minutes is silent', () => {
    assert.equal(laneOf('Worker-1', laneFile({ lastSeen: NOW - SILENT_MS }), NOW, LANES).view, 'busy')
    assert.equal(laneOf('Worker-1', laneFile({ lastSeen: NOW - SILENT_MS - 1 }), NOW, LANES).view, 'silent')
  })

  test('a waiting lane is waiting, however long ago it was seen', () => {
    assert.equal(laneOf('Worker-1', laneFile({ state: 'waiting' }), NOW, LANES).view, 'waiting')
    assert.equal(laneOf('Worker-1', laneFile({ state: 'waiting', lastSeen: NOW - 20 * MINUTE }), NOW, LANES).view, 'waiting')
  })

  test('a busy lane seen within 10 minutes is busy', () => {
    assert.equal(laneOf('Worker-1', laneFile({ lastSeen: NOW - 9 * MINUTE }), NOW, LANES).view, 'busy')
  })

  test('an idle lane, an unknown state or no state is idle', () => {
    for (const state of ['idle', 'thinking', undefined, 3]) {
      assert.equal(laneOf('Worker-1', laneFile({ state }), NOW, LANES).view, 'idle', String(state))
    }
  })

  test('an idle lane with a subagent seen within the hour is running and keeps the subagent', () => {
    const lane = laneOf('Worker-1', laneFile({ state: 'idle', lastSeen: NOW - 20 * MINUTE, subagents: [subagent()] }), NOW, LANES)
    assert.equal(lane.view, 'running')
    assert.deepEqual(lane.subagents, [subagent()])
  })

  test('an idle lane whose subagents are over an hour old is idle, with none', () => {
    const lane = laneOf('Worker-1', laneFile({ state: 'idle', lastSeen: NOW - SUBAGENT_STALE_MS - 1, subagents: [subagent()] }), NOW, LANES)
    assert.equal(lane.view, 'idle')
    assert.deepEqual(lane.subagents, [])
  })

  test('an ended session with subagents is offline, with none', () => {
    const lane = laneOf('Worker-1', laneFile({ state: 'idle', now: 'session ended', subagents: [subagent()] }), NOW, LANES)
    assert.equal(lane.view, 'offline')
    assert.deepEqual(lane.subagents, [])
  })

  test('fields of the wrong type read as unknown', () => {
    const lane = laneOf('Worker-1', laneFile({ state: 'idle', task: 7, now: null, branch: ['feat/x'], pr: '69', prRepo: 5, ctx: '41%', tokens: '182k', window: null, lastSeen: 'yesterday', sent: { to: 'Nobody', at: NOW } }), NOW, LANES)
    assert.deepEqual([lane.task, lane.now, lane.branch, lane.pr, lane.prRepo, lane.ctx, lane.tokens, lane.window, lane.lastSeen, lane.sent], ['', '', '', null, null, null, null, null, null, null])
  })
})

describe('laneOf subagents', () => {
  test('keeps each valid subagent, with a string or null model, and only its five fields', () => {
    const lane = laneOf('Worker-1', laneFile({ subagents: [subagent(), subagent({ id: 'a8', model: null, extra: 'dropped' })] }), NOW, LANES)
    assert.deepEqual(lane.subagents, [subagent(), subagent({ id: 'a8', model: null })])
  })

  test('drops bad items and keeps the rest', () => {
    const bad = [
      null,
      'a7',
      [],
      subagent({ id: 7 }),
      subagent({ type: undefined }),
      subagent({ what: null }),
      subagent({ startedAt: '1795151446668' }),
      subagent({ startedAt: null }),
      subagent({ model: undefined }),
      subagent({ model: 5 }),
    ]
    const lane = laneOf('Worker-1', laneFile({ subagents: [...bad, subagent({ id: 'ok' })] }), NOW, LANES)
    assert.deepEqual(lane.subagents, [subagent({ id: 'ok' })])
  })

  test('are dropped when the lane is offline', () => {
    const lane = laneOf('Worker-1', laneFile({ now: 'session ended', subagents: [subagent()] }), NOW, LANES)
    assert.deepEqual(lane.subagents, [])
  })

  test('are dropped when lastSeen is over 60 minutes old', () => {
    assert.equal(SUBAGENT_STALE_MS, 60 * MINUTE)
    const seenAt = lastSeen => laneOf('Worker-1', laneFile({ state: 'idle', lastSeen, subagents: [subagent()] }), NOW, LANES).subagents
    assert.deepEqual(seenAt(NOW - SUBAGENT_STALE_MS), [subagent()])
    assert.deepEqual(seenAt(NOW - SUBAGENT_STALE_MS - 1), [])
  })

  test('are [] when the field is missing or not a list', () => {
    assert.deepEqual(laneOf('Worker-1', laneFile(), NOW, LANES).subagents, [])
    assert.deepEqual(laneOf('Worker-1', laneFile({ subagents: { a7: subagent() } }), NOW, LANES).subagents, [])
  })
})

describe('laneOf background', () => {
  test('keeps each valid item with only its id, kind, what and startedAt, and a lane with one is running', () => {
    const lane = laneOf('Worker-1', laneFile({ state: 'idle', background: [backgroundItem(), backgroundItem({ id: 'b2', kind: 'shell', extra: 'dropped' })] }), NOW, LANES)
    assert.equal(lane.view, 'running')
    assert.deepEqual(lane.background, [backgroundItem(), backgroundItem({ id: 'b2', kind: 'shell' })])
  })

  test('keeps the monitor, shell and workflow kinds', () => {
    const items = ['monitor', 'shell', 'workflow'].map(kind => backgroundItem({ id: kind, kind }))
    assert.deepEqual(laneOf('Worker-1', laneFile({ state: 'idle', background: items }), NOW, LANES).background, items)
  })

  test('drops bad items and keeps the rest', () => {
    const bad = [
      null,
      'b1',
      [],
      backgroundItem({ id: 7 }),
      backgroundItem({ id: undefined }),
      backgroundItem({ kind: 'job' }),
      backgroundItem({ kind: undefined }),
      backgroundItem({ what: undefined }),
      backgroundItem({ what: null }),
      backgroundItem({ startedAt: '1795151446668' }),
      backgroundItem({ startedAt: null }),
    ]
    const lane = laneOf('Worker-1', laneFile({ background: [...bad, backgroundItem({ id: 'ok' })] }), NOW, LANES)
    assert.deepEqual(lane.background, [backgroundItem({ id: 'ok' })])
  })

  test('are dropped when the lane is offline', () => {
    const lane = laneOf('Worker-1', laneFile({ now: 'session ended', background: [backgroundItem()] }), NOW, LANES)
    assert.equal(lane.view, 'offline')
    assert.deepEqual(lane.background, [])
  })

  test('are dropped when lastSeen is over 60 minutes old, and the lane is idle again', () => {
    const laneAt = lastSeen => laneOf('Worker-1', laneFile({ state: 'idle', lastSeen, background: [backgroundItem()] }), NOW, LANES)
    assert.deepEqual(laneAt(NOW - SUBAGENT_STALE_MS).background, [backgroundItem()])
    assert.equal(laneAt(NOW - SUBAGENT_STALE_MS).view, 'running')
    assert.deepEqual(laneAt(NOW - SUBAGENT_STALE_MS - 1).background, [])
    assert.equal(laneAt(NOW - SUBAGENT_STALE_MS - 1).view, 'idle')
  })

  test('are [] when the field is missing or not a list', () => {
    assert.deepEqual(laneOf('Worker-1', laneFile(), NOW, LANES).background, [])
    assert.deepEqual(laneOf('Worker-1', laneFile({ background: { b1: backgroundItem() } }), NOW, LANES).background, [])
  })

  test('an idle lane, an unknown state or no state with a fresh item is running', () => {
    for (const state of ['idle', 'thinking', undefined, 3]) {
      assert.equal(laneOf('Worker-1', laneFile({ state, background: [backgroundItem()] }), NOW, LANES).view, 'running', String(state))
    }
  })

  test('a busy, waiting or silent lane keeps its view with a fresh item', () => {
    const background = [backgroundItem()]
    assert.equal(laneOf('Worker-1', laneFile({ state: 'busy', background }), NOW, LANES).view, 'busy')
    assert.equal(laneOf('Worker-1', laneFile({ state: 'waiting', background }), NOW, LANES).view, 'waiting')
    assert.equal(laneOf('Worker-1', laneFile({ lastSeen: NOW - SILENT_MS - 1, background }), NOW, LANES).view, 'silent')
  })
})

describe('nextLaneChangeOf', () => {
  test('a busy lane turns silent 1 ms after lastSeen + 10 minutes, as laneOf reads it', () => {
    const file = laneFile({ lastSeen: NOW - 2 * MINUTE })

    const next = nextLaneChangeOf([laneOf('Worker-1', file, NOW, LANES)], NOW)

    assert.equal(next, NOW - 2 * MINUTE + SILENT_MS + 1)
    assert.equal(laneOf('Worker-1', file, next - 1, LANES).view, 'busy')
    assert.equal(laneOf('Worker-1', file, next, LANES).view, 'silent')
  })

  test("a lane's subagents go stale 1 ms after lastSeen + 60 minutes, as laneOf reads them", () => {
    const file = laneFile({ state: 'idle', lastSeen: NOW - 50 * MINUTE, subagents: [subagent()] })

    const next = nextLaneChangeOf([laneOf('Worker-1', file, NOW, LANES)], NOW)

    assert.equal(next, NOW - 50 * MINUTE + SUBAGENT_STALE_MS + 1)
    assert.equal(laneOf('Worker-1', file, next - 1, LANES).subagents.length, 1)
    assert.equal(laneOf('Worker-1', file, next, LANES).subagents.length, 0)
  })

  test("a running lane's background items go stale 1 ms after lastSeen + 60 minutes, and the lane is idle again", () => {
    const file = laneFile({ state: 'idle', lastSeen: NOW - 50 * MINUTE, background: [backgroundItem()] })

    const next = nextLaneChangeOf([laneOf('Worker-1', file, NOW, LANES)], NOW)

    assert.equal(next, NOW - 50 * MINUTE + SUBAGENT_STALE_MS + 1)
    assert.equal(laneOf('Worker-1', file, next - 1, LANES).view, 'running')
    assert.equal(laneOf('Worker-1', file, next, LANES).view, 'idle')
  })

  test('is the earliest over every lane, and none for idle, waiting, silent or offline lanes without subagents', () => {
    const quiet = [
      laneOf('Worker-3', laneFile({ state: 'idle' }), NOW, LANES),
      laneOf('Adviser', laneFile({ state: 'waiting' }), NOW, LANES),
      laneOf('Reviewer', laneFile({ lastSeen: NOW - 11 * MINUTE }), NOW, LANES),
      laneOf('Orchestrator', undefined, NOW, LANES),
      laneOf('Worker-2', laneFile({ now: 'session ended', subagents: [subagent()] }), NOW, LANES),
    ]
    const busy = [laneOf('Worker-1', laneFile({ lastSeen: NOW - 3 * MINUTE }), NOW, LANES), laneOf('Worker-2', laneFile({ lastSeen: NOW - 5 * MINUTE }), NOW, LANES)]

    assert.equal(nextLaneChangeOf([...quiet, ...busy], NOW), NOW - 5 * MINUTE + SILENT_MS + 1)
    assert.equal(nextLaneChangeOf(quiet, NOW), Infinity)
  })
})

describe('watchedFoldersOf', () => {
  test('watched folders are the lanes folder and the factory folder', () => {
    const FACTORY_DIR = join('work', '.factory')
    assert.deepEqual(watchedFoldersOf(FACTORY_DIR, LANES), [
      { dir: join(FACTORY_DIR, 'lanes'), names: LANES.map(name => `${name}.json`) },
      { dir: FACTORY_DIR, names: ['status.json', 'sprint.json'] },
    ])
  })
})

describe('notesOf', () => {
  test('reads recent items, keeping green, yellow or red and null without a colour', () => {
    const recent = [
      note(),
      note({ at: '2026-11-20T05:06:00Z', who: 'Worker-1', what: 'asked for the slot', color: 'yellow' }),
      note({ what: 'deployed', color: 'green' }),
      note({ what: 'broke', color: 'red' }),
    ]
    assert.deepEqual(notesOf(statusFile({ recent })), [
      { at: Date.parse('2026-11-20T07:02:00+02:00'), who: 'Adviser', what: 'handed the login page to Worker-2', color: null },
      { at: Date.parse('2026-11-20T05:06:00Z'), who: 'Worker-1', what: 'asked for the slot', color: 'yellow' },
      { at: Date.parse('2026-11-20T07:02:00+02:00'), who: 'Adviser', what: 'deployed', color: 'green' },
      { at: Date.parse('2026-11-20T07:02:00+02:00'), who: 'Adviser', what: 'broke', color: 'red' },
    ])
  })

  test('skips bad items and keeps the rest', () => {
    const bad = [
      null,
      'handed the login page to Worker-2',
      note({ at: 'yesterday' }),
      note({ at: '2026-11-20T05:02:00' }),
      note({ at: 1795151446668 }),
      note({ who: 3 }),
      note({ what: undefined }),
      note({ color: 'blue' }),
    ]
    assert.deepEqual(notesOf(statusFile({ recent: [...bad, note({ what: 'kept' })] })), [
      { at: Date.parse('2026-11-20T07:02:00+02:00'), who: 'Adviser', what: 'kept', color: null },
    ])
  })

  test('is [] with no file, no recent, a recent that is not a list, or a file that is not JSON', () => {
    assert.deepEqual(notesOf(undefined), [])
    assert.deepEqual(notesOf(statusFile()), [])
    assert.deepEqual(notesOf(statusFile({ recent: note() })), [])
    assert.deepEqual(notesOf('{"recent":'), [])
  })
})

describe('ciOf', () => {
  for (const conclusion of ['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE']) {
    test(`${conclusion} gives failed with the failing job`, () => {
      assert.deepEqual(ciOf([check({ name: 'lint' }), check({ name: 'test', conclusion })], [], 'h69'), {
        kind: 'failed',
        job: 'test',
        finishedAt: Date.parse('2026-11-20T05:01:30Z'),
      })
    })
  }

  test('failed names the first failing check', () => {
    const rollup = [check({ name: 'build' }), check({ name: 'test', conclusion: 'FAILURE' }), check({ name: 'e2e', conclusion: 'CANCELLED' })]
    assert.equal(ciOf(rollup, [], 'h69').job, 'test')
  })

  test('failed has the latest completedAt when every check is completed', () => {
    const rollup = [check({ name: 'test', conclusion: 'FAILURE', completedAt: '2026-11-20T05:02:00Z' }), check({ name: 'lint', completedAt: '2026-11-20T05:04:00Z' })]
    assert.equal(ciOf(rollup, [], 'h69').finishedAt, Date.parse('2026-11-20T05:04:00Z'))
  })

  test('failed has no finishedAt while another check still runs', () => {
    const rollup = [check({ name: 'test', conclusion: 'FAILURE' }), runningCheck({ name: 'e2e' })]
    assert.deepEqual(ciOf(rollup, [], 'h69'), { kind: 'failed', job: 'test', finishedAt: null })
  })

  test('a check not completed gives running since the earliest startedAt', () => {
    const rollup = [
      check({ name: 'lint', startedAt: '2026-11-20T05:00:30Z', completedAt: '2026-11-20T05:01:00Z' }),
      runningCheck({ name: 'test', startedAt: '2026-11-20T05:00:10Z' }),
      runningCheck({ name: 'e2e', status: 'QUEUED', startedAt: '2026-11-20T05:02:00Z' }),
    ]
    assert.deepEqual(ciOf(rollup, [], 'h69'), { kind: 'running', since: Date.parse('2026-11-20T05:00:10Z') })
  })

  test('running skips the zero time gh gives an unstarted check and falls back to the read time', () => {
    const queued = runningCheck({ name: 'e2e', status: 'QUEUED', startedAt: ZERO_TIME })
    assert.deepEqual(ciOf([queued], [], 'h69', NOW), { kind: 'running', since: NOW })
    assert.deepEqual(ciOf([queued, runningCheck({ startedAt: '2026-11-20T05:00:10Z' })], [], 'h69', NOW), {
      kind: 'running',
      since: Date.parse('2026-11-20T05:00:10Z'),
    })
  })

  test('all SUCCESS, NEUTRAL or SKIPPED gives passed with the latest completedAt', () => {
    const rollup = [
      check(),
      check({ name: 'lint', conclusion: 'NEUTRAL', completedAt: '2026-11-20T05:03:00Z' }),
      check({ name: 'deploy', conclusion: 'SKIPPED', completedAt: '2026-11-20T05:00:00Z' }),
    ]
    assert.deepEqual(ciOf(rollup, [], 'h69'), { kind: 'passed', billedMinutes: 5, finishedAt: Date.parse('2026-11-20T05:03:00Z') })
  })

  test('billed minutes sum only the checks with a workflowName, each rounded up to a whole minute', () => {
    const rollup = [
      check({ name: 'a', completedAt: '2026-11-20T05:01:01Z' }),
      check({ name: 'b', completedAt: '2026-11-20T05:02:00Z' }),
      check({ name: 'c', conclusion: 'SKIPPED', completedAt: '2026-11-20T05:00:00Z' }),
      check({ name: 'd', completedAt: '2026-11-20T05:00:01Z' }),
      check({ name: 'hosting', workflowName: '', completedAt: '2026-11-20T05:10:00Z' }),
      check({ name: 'external', workflowName: undefined, completedAt: '2026-11-20T05:10:00Z' }),
    ]
    assert.deepEqual(ciOf(rollup, [], 'h69'), { kind: 'passed', billedMinutes: 5, finishedAt: Date.parse('2026-11-20T05:10:00Z') })
  })

  test('a completed check with another conclusion, like STALE, gives none', () => {
    assert.deepEqual(ciOf([check(), check({ name: 'old', conclusion: 'STALE' })], [], 'h69'), { kind: 'none' })
  })

  test('no checks and an action_required run on the head commit gives approval', () => {
    assert.deepEqual(ciOf([], ['h1', 'h69'], 'h69'), { kind: 'approval' })
  })

  test('no checks and action_required runs on other commits gives none', () => {
    assert.deepEqual(ciOf([], ['h1', 'h2'], 'h69'), { kind: 'none' })
  })

  test('checks win over an action_required run on the head commit', () => {
    assert.equal(ciOf([check()], ['h69'], 'h69').kind, 'passed')
  })

  test('no checks and no action_required run gives none', () => {
    assert.deepEqual(ciOf([], [], 'h69'), { kind: 'none' })
    assert.deepEqual(ciOf(null, [], 'h69'), { kind: 'none' })
  })
})

const OPEN = repo => ['pr', 'list', '--repo', repo, '--state', 'open', '--json', 'number,title,headRefName,headRefOid,isDraft,author,createdAt,statusCheckRollup']
const MERGED = repo => ['pr', 'list', '--repo', repo, '--state', 'merged', '--limit', '50', '--json', 'number,title,mergedAt,headRefName']
const ACTION_REQUIRED = repo => ['run', 'list', '--repo', repo, '--status', 'action_required', '--limit', '20', '--json', 'headSha']
const keyOf = args => args.join(' ')

function outputsOf(repos) {
  const outputs = new Map()
  for (const [repo, { open = [], merged = [], actionRequired = [] }] of Object.entries(repos)) {
    outputs.set(keyOf(OPEN(repo)), open)
    outputs.set(keyOf(MERGED(repo)), merged)
    outputs.set(keyOf(ACTION_REQUIRED(repo)), actionRequired)
  }
  return outputs
}

function fakeGh(repos) {
  const gh = { outputs: outputsOf(repos), calls: [], active: 0, mostActive: 0, failing: null }
  gh.serve = next => {
    gh.outputs = outputsOf(next)
  }
  gh.run = async args => {
    gh.calls.push(args)
    gh.active += 1
    gh.mostActive = Math.max(gh.mostActive, gh.active)
    await tick()
    gh.active -= 1
    const key = keyOf(args)
    if (key === gh.failing || !gh.outputs.has(key)) throw new Error(`gh ${key} failed`)
    const output = gh.outputs.get(key)
    return typeof output === 'string' ? output : JSON.stringify(output)
  }
  return gh
}

const openPr = fields => ({
  number: 69,
  title: 'feat: add the login page',
  headRefName: 'feat/login-page',
  headRefOid: 'h69',
  isDraft: true,
  author: { id: 'U_1', is_bot: false, login: 'octocat', name: '' },
  createdAt: '2026-11-20T04:50:00Z',
  statusCheckRollup: [check()],
  ...fields,
})
const mergedPr = fields => ({ number: 64, title: 'feat: add the settings page', mergedAt: '2026-11-20T05:14:00Z', headRefName: 'feat/settings-page', ...fields })
const allChecked = () => ({ [WEB]: { open: [openPr()], merged: [mergedPr()] }, [API]: { open: [openPr({ number: 54, headRefOid: 'h54' })] }, [DOCS]: {} })

describe('createGitHubReader', () => {
  test('calls gh for each repo in order, one call after another, with the exact arguments', async () => {
    const gh = fakeGh(allChecked())
    await createGitHubReader({ run: gh.run, repos: REPOS }).read()
    assert.deepEqual(gh.calls, [OPEN(WEB), MERGED(WEB), OPEN(API), MERGED(API), OPEN(DOCS), MERGED(DOCS)])
    assert.equal(gh.mostActive, 1)
  })

  test('asks for action_required runs only for a repo with an open PR that has no checks', async () => {
    const gh = fakeGh({
      [WEB]: { open: [openPr()] },
      [API]: { open: [openPr({ number: 54 }), openPr({ number: 27, statusCheckRollup: [] })] },
      [DOCS]: {},
    })
    await createGitHubReader({ run: gh.run, repos: REPOS }).read()
    assert.deepEqual(gh.calls, [OPEN(WEB), MERGED(WEB), OPEN(API), MERGED(API), ACTION_REQUIRED(API), OPEN(DOCS), MERGED(DOCS)])
  })

  test('turns the open and merged PRs into GitHubData, in repo order', async () => {
    const gh = fakeGh({
      [WEB]: {
        open: [
          openPr(),
          openPr({ number: 70, title: 'feat: add the search box', headRefName: 'feat/search-box', headRefOid: 'h70', statusCheckRollup: [check({ conclusion: 'FAILURE' })] }),
        ],
        merged: [mergedPr()],
      },
      [API]: {
        open: [
          openPr({
            number: 27,
            title: 'chore: release main',
            headRefName: 'release-please--branches--main',
            headRefOid: 'h27',
            isDraft: false,
            author: { login: 'app/github-actions' },
            createdAt: '2026-11-11T05:00:00Z',
            statusCheckRollup: [],
          }),
        ],
        merged: [mergedPr({ number: 48, title: 'chore(deps): bump vitest', mergedAt: '2026-11-19T05:00:00Z', headRefName: 'dependabot/npm_and_yarn/vitest-4.1.0' })],
        actionRequired: [{ headSha: 'h1' }, { headSha: 'h27' }],
      },
      [DOCS]: {},
    })
    const before = Date.now()
    const data = await createGitHubReader({ run: gh.run, repos: REPOS }).read()
    assert.ok(data.checkedAt >= before && data.checkedAt <= Date.now())
    assert.deepEqual(data, {
      checkedAt: data.checkedAt,
      open: [
        {
          repo: WEB,
          number: 69,
          title: 'feat: add the login page',
          branch: 'feat/login-page',
          isDraft: true,
          author: 'octocat',
          createdAt: Date.parse('2026-11-20T04:50:00Z'),
          ci: { kind: 'passed', billedMinutes: 2, finishedAt: Date.parse('2026-11-20T05:01:30Z') },
        },
        {
          repo: WEB,
          number: 70,
          title: 'feat: add the search box',
          branch: 'feat/search-box',
          isDraft: true,
          author: 'octocat',
          createdAt: Date.parse('2026-11-20T04:50:00Z'),
          ci: { kind: 'failed', job: 'test', finishedAt: Date.parse('2026-11-20T05:01:30Z') },
        },
        {
          repo: API,
          number: 27,
          title: 'chore: release main',
          branch: 'release-please--branches--main',
          isDraft: false,
          author: 'app/github-actions',
          createdAt: Date.parse('2026-11-11T05:00:00Z'),
          ci: { kind: 'approval' },
        },
      ],
      merged: [
        { repo: WEB, number: 64, title: 'feat: add the settings page', branch: 'feat/settings-page', mergedAt: Date.parse('2026-11-20T05:14:00Z') },
        { repo: API, number: 48, title: 'chore(deps): bump vitest', branch: 'dependabot/npm_and_yarn/vitest-4.1.0', mergedAt: Date.parse('2026-11-19T05:00:00Z') },
      ],
    })
  })

  test("repos are the config's plus the sprint's", async () => {
    const gh = fakeGh({ [WEB]: {}, [API]: {}, [APP]: {} })
    await createGitHubReader({ run: gh.run, repos: [WEB, API], sprintRepos: async () => [APP] }).read()
    assert.deepEqual(
      gh.calls.map(args => args[3]),
      [WEB, WEB, API, API, APP, APP],
    )
  })

  test('a read while one runs gets the same promise and makes no extra calls', async () => {
    const gh = fakeGh(allChecked())
    const reader = createGitHubReader({ run: gh.run, repos: REPOS })
    const first = reader.read()
    const second = reader.read()
    assert.equal(first, second)
    await first
    assert.equal(gh.calls.length, 6)
    assert.equal(gh.mostActive, 1)
    await reader.read()
    assert.equal(gh.calls.length, 12)
  })

  test('keeps the last full read when any call fails, and gives null before the first', async () => {
    const gh = fakeGh(allChecked())
    const reader = createGitHubReader({ run: gh.run, repos: REPOS })
    gh.failing = keyOf(MERGED(DOCS))
    assert.equal(await reader.read(), null)

    gh.failing = null
    const full = await reader.read()
    assert.equal(full.open.length, 2)

    gh.serve({ [WEB]: { open: [openPr({ number: 71 })] }, [API]: {}, [DOCS]: {} })
    gh.failing = keyOf(MERGED(DOCS))
    assert.deepEqual(await reader.read(), full)
  })

  test('treats output that is not a JSON list as a failed call', async () => {
    for (const output of ['not json', '{}', 'null']) {
      const gh = fakeGh(allChecked())
      gh.outputs.set(keyOf(MERGED(API)), output)
      assert.equal(await createGitHubReader({ run: gh.run, repos: REPOS }).read(), null, output)
    }
  })

  test('keeps billed minutes per repo#number@headRefOid until the head changes', async () => {
    const twoMinutes = [check({ completedAt: '2026-11-20T05:01:30Z' })]
    const fiveMinutes = [check({ completedAt: '2026-11-20T05:05:00Z' })]
    const tenMinutes = [check({ completedAt: '2026-11-20T05:10:00Z' })]
    const prOn = (head, statusCheckRollup) => ({ open: [openPr({ headRefOid: head, statusCheckRollup })] })
    const gh = fakeGh({ [WEB]: prOn('h1', twoMinutes), [API]: prOn('h1', fiveMinutes), [DOCS]: {} })
    const reader = createGitHubReader({ run: gh.run, repos: REPOS })
    const billedOf = data => data.open.map(pr => pr.ci.billedMinutes)

    assert.deepEqual(billedOf(await reader.read()), [2, 5])

    gh.serve({ [WEB]: prOn('h1', tenMinutes), [API]: prOn('h1', tenMinutes), [DOCS]: {} })
    assert.deepEqual(billedOf(await reader.read()), [2, 5])

    gh.serve({ [WEB]: prOn('h2', tenMinutes), [API]: prOn('h1', tenMinutes), [DOCS]: {} })
    assert.deepEqual(billedOf(await reader.read()), [10, 5])
  })

  test('reads the given repos, then the sprint repos not among them, one call after another', async () => {
    const gh = fakeGh({ [WEB]: {}, [API]: {}, [DOCS]: {}, [APP]: {} })
    await createGitHubReader({ run: gh.run, repos: REPOS, sprintRepos: async () => [APP] }).read()
    assert.deepEqual(gh.calls, [OPEN(WEB), MERGED(WEB), OPEN(API), MERGED(API), OPEN(DOCS), MERGED(DOCS), OPEN(APP), MERGED(APP)])
    assert.equal(gh.mostActive, 1)
  })

  test('a sprint repo already among the repos, or listed twice, is read once', async () => {
    const gh = fakeGh({ [WEB]: {}, [API]: {}, [DOCS]: {}, [APP]: {} })
    await createGitHubReader({ run: gh.run, repos: REPOS, sprintRepos: async () => [API, APP, APP] }).read()
    assert.deepEqual(gh.calls, [OPEN(WEB), MERGED(WEB), OPEN(API), MERGED(API), OPEN(DOCS), MERGED(DOCS), OPEN(APP), MERGED(APP)])
  })

  test('asks sprintRepos on every read, so a read after a change uses the new list', async () => {
    const gh = fakeGh({ [WEB]: {}, [API]: {}, [DOCS]: {}, [APP]: {} })
    let sprintRepos = []
    const reader = createGitHubReader({ run: gh.run, repos: REPOS, sprintRepos: async () => sprintRepos })
    await reader.read()
    assert.deepEqual(gh.calls, [OPEN(WEB), MERGED(WEB), OPEN(API), MERGED(API), OPEN(DOCS), MERGED(DOCS)])

    sprintRepos = [APP]
    gh.calls.length = 0
    await reader.read()
    assert.deepEqual(gh.calls, [OPEN(WEB), MERGED(WEB), OPEN(API), MERGED(API), OPEN(DOCS), MERGED(DOCS), OPEN(APP), MERGED(APP)])
  })
})

async function folderWith(t, files) {
  const folder = await mkdtemp(join(tmpdir(), 'software-factory-read-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(folder, path)), { recursive: true })
    await writeFile(join(folder, path), text)
  }
  return folder
}

async function contentsUnder(dir) {
  const names = (await readdir(dir, { recursive: true })).sort()
  return Promise.all(names.map(async name => [name, await readFile(join(dir, name), 'utf8').catch(() => null)]))
}

describe('readLocal', () => {
  test('reads the six lanes, status.json with its notes, sprint.json and free RAM, and writes nothing', async t => {
    const factory = await folderWith(t, {
      'lanes/Worker-1.json': laneFile(),
      'lanes/Worker-2.json': '{"state":',
      'lanes/Reviewer.json': laneFile({ name: 'Reviewer', state: 'idle' }),
      'lanes/Stranger.json': laneFile({ name: 'Stranger' }),
      'status.json': statusFile({ recent: [note()] }),
      'sprint.json': sprintText,
    })
    const before = await contentsUnder(factory)

    const local = await readLocal(factory, LANES, NOW)

    assert.deepEqual(Object.keys(local).sort(), ['lanes', 'notes', 'ramMb', 'sprint', 'status'])
    assert.deepEqual(
      local.lanes.map(lane => lane.name),
      [...LANES],
    )
    assert.deepEqual(
      local.lanes.map(lane => lane.view),
      ['offline', 'offline', 'busy', 'offline', 'offline', 'idle'],
    )
    assert.deepEqual(local.lanes[2], laneOf('Worker-1', laneFile(), NOW, LANES))
    assert.deepEqual(local.status, {
      kind: 'read',
      updatedAt: Date.parse('2026-11-20T05:15:00Z'),
      slot: null,
      queue: [],
    })
    assert.deepEqual(local.sprint, {
      kind: 'read',
      name: 'Example sprint',
      pieces: [{ name: 'add the login page', wave: 2, repo: WEB, branch: 'feat/login-page', published: null }],
      skipped: 1,
    })
    assert.deepEqual(local.notes, [{ at: Date.parse('2026-11-20T07:02:00+02:00'), who: 'Adviser', what: 'handed the login page to Worker-2', color: null }])
    assert.equal(typeof local.ramMb, 'number')
    assert.ok(local.ramMb > 0)
    assert.deepEqual(await contentsUnder(factory), before)
  })

  test('with no .factory folder every lane is offline and the status and sprint files are missing', async t => {
    const temp = await folderWith(t, {})
    const local = await readLocal(join(temp, '.factory'), LANES, NOW)
    assert.deepEqual(
      local.lanes.map(lane => lane.view),
      LANES.map(() => 'offline'),
    )
    assert.deepEqual(local.status, { kind: 'missing' })
    assert.deepEqual(local.sprint, { kind: 'missing' })
    assert.deepEqual(local.notes, [])
    assert.deepEqual(await readdir(temp), [])
  })

  test('lanes come from the argument', async t => {
    const factory = await folderWith(t, {
      'lanes/Worker-1.json': laneFile({ sent: { to: 'Worker-2', at: NOW - 1_000 } }),
    })
    const four = ['Orchestrator', 'Adviser', 'Worker-1', 'Reviewer']
    const withFour = await readLocal(factory, four, NOW)
    assert.deepEqual(withFour.lanes.map(lane => lane.name), four)
    assert.equal(withFour.lanes[2].sent, null)
    const withAll = await readLocal(factory, LANES, NOW)
    assert.deepEqual(withAll.lanes[2].sent, { to: 'Worker-2', at: NOW - 1_000 })
  })

  test('status.json gives the slot, queue and notes', async t => {
    const factory = await folderWith(t, {
      'status.json': statusFile({ slot: { holder: 'Worker-1', what: 'full test suite' }, queue: [{ holder: 'Worker-2', what: 'emulator run' }], recent: [note()] }),
    })
    const local = await readLocal(factory, LANES, NOW)
    assert.deepEqual(local.status.slot, { holder: 'Worker-1', what: 'full test suite' })
    assert.deepEqual(local.status.queue, [{ holder: 'Worker-2', what: 'emulator run' }])
    assert.deepEqual(local.notes, [{ at: Date.parse('2026-11-20T07:02:00+02:00'), who: 'Adviser', what: 'handed the login page to Worker-2', color: null }])
  })
})

describe('sprintReposOf', () => {
  test('returns the distinct GitHub repos of the pieces, in file order, and skips a local repo', async t => {
    const factory = await folderWith(t, {
      'sprint.json': JSON.stringify({
        name: 'Example sprint',
        pieces: [
          { name: 'add the login page', wave: 1, repo: WEB, branch: 'feat/login-page' },
          { name: 'add the search box', wave: 1, repo: APP, branch: 'feat/search-box' },
          { name: 'add the settings page', wave: 2, repo: WEB, branch: 'feat/settings-page' },
          { name: 'Board', wave: 2, repo: 'local-notes', branch: 'feat/board' },
        ],
      }),
    })
    assert.deepEqual(await sprintReposOf(factory), [WEB, APP])
  })

  test('is [] when sprint.json is missing or is not JSON', async t => {
    assert.deepEqual(await sprintReposOf(await folderWith(t, {})), [])
    assert.deepEqual(await sprintReposOf(await folderWith(t, { 'sprint.json': '{"name":' })), [])
  })
})