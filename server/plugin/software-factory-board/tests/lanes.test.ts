import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'

import type { Factory } from '../hooks/factory'
import type { BackgroundTask, Lane, PullRequest, Registered, Subagent } from '../types'
import { BACKGROUND_STALE_MS, SILENT_MS, asksQuestion, branchIn, briefOf, isLane, laneAddressed, laneFile, prGone, prIn, prOf, readLanes, readRegistry, repoShort, runningStepOf, viewOf } from '../hooks/lanes'

const WEB = 'acme/web'
const API = 'acme/api'
const DOCS = 'acme/docs'
const ROSTER = ['Orchestrator', 'Adviser', 'Worker-1', 'Reviewer']
const NOW = 1_800_000_000_000

const open = (repo: string, number: number, branch: string): PullRequest => ({ repo, number, title: `PR ${number}`, branch, isDraft: false })
const laneWith = (change: Partial<Lane>): Lane => ({ name: 'Worker-2', state: 'busy', task: '', now: '', branch: '', pr: null, prRepo: null, ctx: null, lastSeen: 0, ...change })
const SHELL: BackgroundTask = { id: 'shell-1', kind: 'shell', what: 'Wait for the deploy', startedAt: 1_800_000_000_000 }
const AGENT: Subagent = { id: 'agent-1', type: 'builder', model: null, what: 'Fix one load failure', startedAt: 1_800_000_000_000 }
const WORKER_ROW: Registered = { sessionId: 'sess-1', name: 'Worker-1', status: 'busy', updatedAt: NOW }

type Files = Record<string, string>

const engineWith = (env: Record<string, string>, files: Files = {}, listed: string[] = []) =>
  ({
    env: { get: async (name: string) => env[name] },
    fs: {
      read: async (path: string) => {
        const text = files[path]
        if (text === undefined) throw new Error(`no file at ${path}`)
        return text
      },
      list: async (dir: string) => {
        listed.push(dir)
        return Object.keys(files)
          .filter(path => path.startsWith(`${dir}/`))
          .map(path => ({ kind: 'file', name: path.slice(dir.length + 1) }))
      },
    },
  }) as unknown as EngineInterface

test('lanes are passed in, not fixed', async () => {
  expect(isLane('Worker-1', ROSTER)).toBe(true)
  expect(isLane('Nobody', ROSTER)).toBe(false)
  expect(isLane('reviewer', ROSTER)).toBe(false)
  expect(isLane(undefined, ROSTER)).toBe(false)
  expect(laneFile('C:/work/projects/.factory', 'Reviewer')).toBe('C:/work/projects/.factory/lanes/Reviewer.json')
})

test("reads the Adviser's brief, the branch, the PR and a question", async () => {
  expect(briefOf('<cross-session-message from="uds:x" from-name="Adviser">\nYour task: add the login page.\nMore lines.')).toBe('add the login page.')
  expect(briefOf('#53 is merged. Update your lane and stand by.')).toBe(null)
  expect(branchIn('git switch -q -c feat/login-page origin/main')).toBe('feat/login-page')
  expect(branchIn('git push -q -u origin fix/login-fields 2>&1')).toBe('fix/login-fields')
  expect(prIn('{"stdout":"https://github.com/acme/web/pull/57\\n"}')).toEqual({ repo: WEB, number: 57 })
  expect(asksQuestion('Question 1: drop the line, or point it elsewhere?\nI suggest dropping it.')).toBe(true)
  expect(asksQuestion('PR #57 passed all CI checks. Standing by.')).toBe(false)
})

test('reads the repo and the number from a pull request address', async () => {
  expect(prIn('{"stdout":"https://github.com/acme/api/pull/25\\n"}')).toEqual({ repo: API, number: 25 })
  expect(prIn('{"stdout":"Everything up-to-date\\n"}')).toBe(null)
})

test('repoShort drops any owner', async () => {
  expect(repoShort(WEB)).toBe('web')
  expect(repoShort('web')).toBe('web')
})

test("finds a lane's open PR by its branch, then by number and repo, then by a number only one repo has", async () => {
  const both = [open(WEB, 25, 'feat/a'), open(API, 25, 'feat/b')]
  expect(prOf(laneWith({ branch: 'feat/b' }), both)).toEqual(both[1])
  expect(prOf(laneWith({ pr: 25, prRepo: WEB }), both)).toEqual(both[0])
  expect(prOf(laneWith({ pr: 25 }), both)).toBe(undefined)
  expect(prOf(laneWith({ pr: 25 }), [both[1]!])).toEqual(both[1])
  expect(prOf(laneWith({}), both)).toBe(undefined)
  expect(prOf(undefined, both)).toBe(undefined)
})

test("calls a lane's PR gone only when its repo was read and no open PR has its number", async () => {
  const both = [open(WEB, 25, 'feat/a'), open(API, 25, 'feat/b')]
  const github = { repos: [WEB, API, DOCS], prs: both }
  const writtenBeforeRepos: Lane = { name: 'Worker-2', state: 'busy', task: '', now: '', branch: '', pr: 25, ctx: null, lastSeen: 0 }
  expect(prGone(laneWith({ pr: 25 }), github)).toBe(false)
  expect(prGone(laneWith({ pr: 25, prRepo: WEB }), github)).toBe(false)
  expect(prGone(laneWith({ pr: 25, prRepo: DOCS }), github)).toBe(true)
  expect(prGone(laneWith({ pr: 31 }), github)).toBe(false)
  expect(prGone(laneWith({ pr: 31, prRepo: WEB }), github)).toBe(true)
  expect(prGone(laneWith({ pr: 31, prRepo: WEB }), { repos: [API], prs: both })).toBe(false)
  expect(prGone(laneWith({ pr: 31, prRepo: WEB }), { repos: [], prs: [] })).toBe(false)
  expect(prGone(laneWith({}), github)).toBe(false)
  expect(prGone(writtenBeforeRepos, github)).toBe(false)
  expect(prOf(writtenBeforeRepos, [both[0]!])).toEqual(both[0])
  expect(prGone(undefined, github)).toBe(false)
})

test('a lane is busy, waiting, silent or offline by the registry and its file', async () => {
  const now = 1_800_000_000_000
  const lane: Lane = { name: 'Worker-3', state: 'waiting', task: 'add the login page', now: 'done', branch: '', pr: null, ctx: 40, lastSeen: now - 1000 }
  const registered: Registered = { sessionId: 's1', name: 'Worker-3', status: 'idle', updatedAt: now - 1000 }
  const stale = now - SILENT_MS - 1
  expect(viewOf(lane, registered, now)).toBe('waiting')
  expect(viewOf(lane, { ...registered, status: 'busy' }, now)).toBe('busy')
  expect(viewOf({ ...lane, state: 'busy', lastSeen: stale }, { ...registered, status: 'busy', updatedAt: stale }, now)).toBe('silent')
  expect(viewOf({ ...lane, state: 'idle' }, registered, now)).toBe('idle')
  expect(viewOf(lane, undefined, now)).toBe('offline')
})

test('a lane holding background tasks seen within the hour reads running, and without them idle', async () => {
  const now = 1_800_000_000_000
  const registered: Registered = { sessionId: 's1', name: 'Worker-3', status: 'idle', updatedAt: now - 1000 }
  const idle = laneWith({ name: 'Worker-3', state: 'idle', lastSeen: now - 1000 })
  expect(viewOf({ ...idle, background: [SHELL] }, registered, now)).toBe('running')
  expect(viewOf({ ...idle, background: [] }, registered, now)).toBe('idle')
  expect(viewOf(idle, registered, now)).toBe('idle')
})

test('background tasks last seen over an hour ago read idle, and at exactly an hour still read running', async () => {
  const now = 1_800_000_000_000
  const registered: Registered = { sessionId: 's1', name: 'Worker-3', status: 'idle', updatedAt: now - 1000 }
  const seenAt = (lastSeen: number) => laneWith({ name: 'Worker-3', state: 'idle', lastSeen, background: [SHELL] })
  expect(BACKGROUND_STALE_MS).toBe(60 * 60 * 1000)
  expect(viewOf(seenAt(now - BACKGROUND_STALE_MS), registered, now)).toBe('running')
  expect(viewOf(seenAt(now - BACKGROUND_STALE_MS - 1), registered, now)).toBe('idle')
})

test('busy, waiting, silent and offline keep winning over background tasks', async () => {
  const now = 1_800_000_000_000
  const registered: Registered = { sessionId: 's1', name: 'Worker-3', status: 'idle', updatedAt: now - 1000 }
  const withShell = (change: Partial<Lane>) => laneWith({ name: 'Worker-3', lastSeen: now - 1000, background: [SHELL], ...change })
  expect(viewOf(withShell({ state: 'busy' }), registered, now)).toBe('busy')
  expect(viewOf(withShell({ state: 'waiting' }), registered, now)).toBe('waiting')
  expect(viewOf(withShell({ state: 'busy', lastSeen: now - SILENT_MS - 1 }), { ...registered, status: 'busy', updatedAt: now - SILENT_MS - 1 }, now)).toBe('silent')
  expect(viewOf(withShell({ state: 'idle' }), undefined, now)).toBe('offline')
})

test('an idle lane with a subagent seen within the hour reads running', async () => {
  const now = 1_800_000_000_000
  const registered: Registered = { sessionId: 's1', name: 'Worker-3', status: 'idle', updatedAt: now - 1000 }
  const idle = laneWith({ name: 'Worker-3', state: 'idle', lastSeen: now - 1000 })
  expect(viewOf({ ...idle, subagents: [AGENT] }, registered, now)).toBe('running')
  expect(viewOf({ ...idle, subagents: [] }, registered, now)).toBe('idle')
})

test('a subagent last seen over an hour ago reads idle, and at exactly an hour still reads running', async () => {
  const now = 1_800_000_000_000
  const registered: Registered = { sessionId: 's1', name: 'Worker-3', status: 'idle', updatedAt: now - 1000 }
  const seenAt = (lastSeen: number) => laneWith({ name: 'Worker-3', state: 'idle', lastSeen, subagents: [AGENT] })
  expect(viewOf(seenAt(now - BACKGROUND_STALE_MS), registered, now)).toBe('running')
  expect(viewOf(seenAt(now - BACKGROUND_STALE_MS - 1), registered, now)).toBe('idle')
})

test('busy, waiting, silent and offline keep winning over subagents', async () => {
  const now = 1_800_000_000_000
  const registered: Registered = { sessionId: 's1', name: 'Worker-3', status: 'idle', updatedAt: now - 1000 }
  const withAgent = (change: Partial<Lane>) => laneWith({ name: 'Worker-3', lastSeen: now - 1000, subagents: [AGENT], ...change })
  expect(viewOf(withAgent({ state: 'busy' }), registered, now)).toBe('busy')
  expect(viewOf(withAgent({ state: 'waiting' }), registered, now)).toBe('waiting')
  expect(viewOf(withAgent({ state: 'busy', lastSeen: now - SILENT_MS - 1 }), { ...registered, status: 'busy', updatedAt: now - SILENT_MS - 1 }, now)).toBe('silent')
  expect(viewOf(withAgent({ state: 'idle' }), undefined, now)).toBe('offline')
})

test('a running lane reads waiting on subagents while it has any, and else the step its background gives', async () => {
  expect(runningStepOf([AGENT], [SHELL])).toBe('waiting on subagents')
  expect(runningStepOf([AGENT], [])).toBe('waiting on subagents')
  expect(runningStepOf([], [SHELL])).toBe('in background')
  expect(runningStepOf([], [{ kind: 'monitor' }])).toBe('monitoring')
})

test('the registry is read from CLAUDE_CONFIG_DIR when it is set', async () => {
  const listed: string[] = []
  const files = { '/fake-home/claude-work/sessions/s1.json': JSON.stringify(WORKER_ROW) }
  const engine = engineWith({ CLAUDE_CONFIG_DIR: '/fake-home/claude-work', HOME: '/fake-home' }, files, listed)

  expect(await readRegistry(engine)).toEqual([WORKER_ROW])
  expect(listed).toEqual(['/fake-home/claude-work/sessions'])
})

test('the registry falls back to the home folder', async () => {
  const homeListed: string[] = []
  const homeFiles = { '/fake-home/.claude/sessions/s1.json': JSON.stringify(WORKER_ROW) }
  expect(await readRegistry(engineWith({ HOME: '/fake-home' }, homeFiles, homeListed))).toEqual([WORKER_ROW])
  expect(homeListed).toEqual(['/fake-home/.claude/sessions'])

  const profileListed: string[] = []
  const profileFiles = { 'C:/fake-home/.claude/sessions/s1.json': JSON.stringify(WORKER_ROW) }
  expect(await readRegistry(engineWith({ USERPROFILE: 'C:/fake-home', HOME: '/fake-home' }, profileFiles, profileListed))).toEqual([WORKER_ROW])
  expect(profileListed).toEqual(['C:/fake-home/.claude/sessions'])
})

test('lanes are read in the order of the factory, and a lane with no file is left out', async () => {
  const factory: Factory = { dir: 'C:/work/projects/.factory', lanes: ['Reviewer', 'Worker-1', 'Orchestrator'], repos: [], port: 4317 }
  const reviewer = laneWith({ name: 'Reviewer' })
  const orchestrator = laneWith({ name: 'Orchestrator' })
  const files = {
    'C:/work/projects/.factory/lanes/Orchestrator.json': JSON.stringify(orchestrator),
    'C:/work/projects/.factory/lanes/Reviewer.json': JSON.stringify(reviewer),
  }

  expect(await readLanes(engineWith({}, files), factory)).toEqual([reviewer, orchestrator])
})

test('a lane is addressed by its name in any case, or by its pipe', async () => {
  const pipe = 'uds:/fake-home/cc-msg-a1b2'
  const files = {
    '/fake-home/.claude/sessions/s1.json': JSON.stringify({ ...WORKER_ROW, messagingSocketPath: pipe }),
    '/fake-home/.claude/sessions/s2.json': JSON.stringify({ sessionId: 'sess-2', name: 'Outsider', status: 'idle', updatedAt: NOW, messagingSocketPath: 'uds:/fake-home/cc-msg-c3d4' }),
  }
  const engine = engineWith({ HOME: '/fake-home' }, files)

  expect(await laneAddressed(engine, ROSTER, ' adviser ')).toBe('Adviser')
  expect(await laneAddressed(engine, ROSTER, pipe)).toBe('Worker-1')
  expect(await laneAddressed(engine, ROSTER, 'uds:/fake-home/cc-msg-c3d4')).toBe(null)
  expect(await laneAddressed(engine, ROSTER, 'Nobody')).toBe(null)
})
