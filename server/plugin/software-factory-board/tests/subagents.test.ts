import { expect, test } from 'claude-code/testing'
import type { AgentInfo, On } from 'claude-code'

import { runningSubagents } from '../hooks/subagents'
import type { Lane } from '../types'

const FACTORY = 'C:/work/projects/.factory'
const HOME = 'C:/fake-home'
const LANE_FILE = `${FACTORY}/lanes/Worker-2.json`
const NOW = 1_800_000_000_000
const asWritten = (path: string) => path.replaceAll('\\', '/').replace(/^.+(?=C:\/)/, '')

const FACTORY_ENV: Record<string, string> = { FACTORY_DIR: FACTORY, USERPROFILE: HOME }
const FACTORY_CONFIG = '{"workers":["Worker-1","Worker-2","Worker-3"],"board":{"port":4317,"repos":["acme/web"]}}'

const WORKER_2: Lane = { name: 'Worker-2', state: 'busy', task: 'Search', now: 'thinking', branch: 'feat/search', pr: null, prRepo: null, ctx: 30, lastSeen: NOW - 5000, sessionId: 'w2' }

const agent = (id: string, given: Partial<AgentInfo> = {}): AgentInfo => ({
  id,
  description: 'login-page.md',
  type: 'plan-builder',
  status: 'running',
  kind: 'local_agent',
  taskStatus: 'running',
  label: 'login-page.md',
  startTime: NOW - 60_000,
  cwd: HOME,
  model: 'opus',
  tokenCount: 0,
  tokenSamples: [],
  hasRow: false,
  ...given,
})

const PLAN_BUILDER = { id: 'agent-9', type: 'plan-builder', model: 'opus', what: 'login-page.md', startedAt: NOW - 60_000 }

function aWorkerSession(on: On, agents: () => AgentInfo[]) {
  const files: Record<string, string> = {
    [`${HOME}/.claude/sessions/4242.json`]: JSON.stringify({ sessionId: 'w2', name: 'Worker-2', status: 'busy', updatedAt: NOW }),
    [LANE_FILE]: JSON.stringify(WORKER_2),
    [`${FACTORY}/config.json`]: FACTORY_CONFIG,
  }
  on('env.get', (_$, e) => ({ value: FACTORY_ENV[e.name] }))
  on('session.id', () => ({ value: 'w2' }))
  on('clock.now', () => ({ value: NOW }))
  on('fs.list', () => ({ value: [{ name: '4242.json', kind: 'file', size: 80, mtimeMs: NOW, isLink: false }] }))
  on('fs.read', (_$, e) => ({ value: files[asWritten(e.path)] ?? '' }))
  on('fs.write', (_$, e) => {
    files[asWritten(e.path)] = e.text
    return { value: undefined }
  })
  on('ui.log', () => ({ value: undefined }))
  on('agent.list', () => ({ value: agents() }))
  on('agent.spawn', () => ({ model: 'opus', agentId: 'agent-9' }))
  on('turn.complete', () => ({ text: 'done' }))
  return () => JSON.parse(files[LANE_FILE]!) as Lane
}

const SPAWN = {
  prompt: 'Write the plan.',
  tool_use_id: 'toolu_1',
  provider: { plugin: 'engine', tier: 'core' },
  description: 'login-page.md',
  subagentType: 'plan-builder',
  parentModel: 'opus',
  background: true,
  fork: false,
} as const

const subagentEnd = { answer: 'Plan written.', durationMs: 60_000, isAborted: false, turnId: 't7', agentId: 'agent-9', reason: 'answer' } as const

test('keeps the running, pending and waiting subagents, and drops finished ones and teammates', () => {
  const agents = [
    agent('agent-1', { status: 'running' }),
    agent('agent-2', { status: 'pending', model: undefined }),
    agent('agent-3', { status: 'waiting' }),
    agent('agent-4', { status: 'completed' }),
    agent('agent-5', { status: 'failed' }),
    agent('agent-6', { status: 'killed' }),
    agent('teammate-1', { status: 'running', kind: 'in_process_teammate', type: 'teammate' }),
  ]

  expect(runningSubagents(agents).map(s => [s.id, s.model])).toEqual([
    ['agent-1', 'opus'],
    ['agent-2', null],
    ['agent-3', 'opus'],
  ])
  expect(runningSubagents([agent('agent-9')])).toEqual([PLAN_BUILDER])
})

test("writes the session's running subagents to its lane file when one starts", async ($, on) => {
  const laneFile = aWorkerSession(on, () => [agent('agent-9')])

  const started = await $.agent.spawn(SPAWN)

  expect(started).toMatchObject({ agentId: 'agent-9' })
  expect(laneFile()).toMatchObject({ ...WORKER_2, subagents: [PLAN_BUILDER], lastSeen: NOW })
})

test("rewrites the list when a subagent's turn completes", async ($, on) => {
  let running = [agent('agent-9')]
  const laneFile = aWorkerSession(on, () => running)
  await $.agent.spawn(SPAWN)

  running = [agent('agent-9', { status: 'completed' })]
  await $.turn.complete(subagentEnd)

  expect(laneFile().subagents).toEqual([])
})

test("leaves the lane file as it was when the agent list can't be read, and raises nothing", async ($, on) => {
  const laneFile = aWorkerSession(on, () => {
    throw new Error('agent list unavailable')
  })

  const started = await $.agent.spawn(SPAWN)
  const done = await $.turn.complete(subagentEnd)

  expect(started).toMatchObject({ agentId: 'agent-9' })
  expect(done).toMatchObject({ text: 'done' })
  expect(laneFile()).toEqual(WORKER_2)
})

test("still writes the main loop's turn end when the agent list can't be read, and keeps the subagents as they were", async ($, on) => {
  let listReadable = true
  const laneFile = aWorkerSession(on, () => {
    if (!listReadable) throw new Error('agent list unavailable')
    return [agent('agent-9')]
  })
  on('session.usage', () => ({ value: { id: 'w2', startedAt: NOW, context: { window: 200_000, percent: 42 }, rateLimits: [], version: '2.1.327' } }))
  await $.agent.spawn(SPAWN)

  listReadable = false
  const done = await $.turn.complete({ answer: 'Done.', durationMs: 5000, isAborted: false, turnId: 't1', reason: 'answer' })

  expect(done).toMatchObject({ text: 'done' })
  expect(laneFile()).toEqual({ ...WORKER_2, state: 'idle', now: 'done', ctx: 42, tokens: null, window: 200_000, subagents: [PLAN_BUILDER], lastSeen: NOW })
})

test('clears the list when the session ends', async ($, on) => {
  const laneFile = aWorkerSession(on, () => [agent('agent-9')])
  on('session.end', () => ({ sessionId: 'w2' }))
  await $.agent.spawn(SPAWN)

  await $.session.end({ reason: 'other', sessionId: 'w2', resume: { id: 'w2' } })

  expect(laneFile()).toMatchObject({ now: 'session ended', subagents: [] })
})
