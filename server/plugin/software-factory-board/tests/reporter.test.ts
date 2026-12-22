import { expect, test } from 'claude-code/testing'
import type { On, ToolCallArgs } from 'claude-code'

import type { BackgroundTask, Lane } from '../types'

const FACTORY = 'C:/work/projects/.factory'
const HOME = 'C:/fake-home'
const REGISTRY = `${HOME}/.claude/sessions`
const LANE_FILE = `${FACTORY}/lanes/Worker-2.json`
const WORKER_1_FILE = `${FACTORY}/lanes/Worker-1.json`
const NOW = 1_800_000_000_000
const asWritten = (path: string) => path.replaceAll('\\', '/').replace(/^.+(?=C:\/)/, '')

const FACTORY_ENV: Record<string, string> = { FACTORY_DIR: FACTORY, USERPROFILE: HOME }
const FACTORY_CONFIG = '{"workers":["Worker-1","Worker-2","Worker-3"],"board":{"port":4317,"repos":["acme/web"]}}'

type RegistryRow = { sessionId: string; name: string; status: string; updatedAt: number; messagingSocketPath?: string }

const WORKER_ROW: RegistryRow = { sessionId: 'w2', name: 'Worker-2', status: 'busy', updatedAt: NOW }
const ADVISER_ROW: RegistryRow = { sessionId: 'ad', name: 'Adviser', status: 'idle', updatedAt: NOW, messagingSocketPath: '\\\\.\\pipe\\LOCAL\\cc-msg-a1b2' }

const WORKER_2: Lane = { name: 'Worker-2', state: 'idle', task: 'add the login page', now: 'done', branch: 'feat/login-page', pr: 47, prRepo: 'acme/web', ctx: 30, lastSeen: NOW - 5000, sessionId: 'w2' }
const LEFT_BY_AN_EARLIER_SESSION: Lane = {
  ...WORKER_2,
  sessionId: 'w9',
  state: 'busy',
  now: 'running the tests',
  tokens: 182_000,
  window: 1_000_000,
  subagents: [{ id: 'agent-1', type: 'Explore', model: null, what: 'read the plan', startedAt: NOW - 1000 }],
  sent: { to: 'Adviser', at: NOW - 2000 },
}
const { sessionId: _unstamped, ...NAMING_NO_SESSION } = WORKER_2

const WATCH: BackgroundTask = { id: 'monitor-1', kind: 'monitor', what: 'web main CI', startedAt: NOW - 60_000 }
const WATCHING: Lane = { ...WORKER_2, background: [WATCH] }
const SHELL: BackgroundTask = { id: 'shell-1', kind: 'shell', what: 'Wait for the deploy', startedAt: NOW - 30_000 }
const SHELLING: Lane = { ...WORKER_2, background: [SHELL] }
const MONITOR_STARTED = { taskId: 'monitor-1', timeoutMs: 1800000, persistent: false }
const SHELL_STARTED = { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'shell-1', backgroundOutputPath: 'C:\\out\\shell-1.output' }
const WORKFLOW_STARTED = { status: 'async_launched', taskId: 'workflow-1', workflowName: 'web release' }
const MONITOR_EVENT = `<task-notification>\n<task-id>monitor-1</task-id>\n<summary>Monitor event: "web main CI"</summary>\n<event>main CI 1234567890: success</event>\n</task-notification>`
const MONITOR_EXPIRED = `<task-notification>\n<task-id>monitor-1</task-id>\n<summary>Monitor event: "web main CI"</summary>\n<event>[Monitor expired after 30m with 3 events delivered. Re-arm it if you still need the watch.]</event>\n</task-notification>`
const MONITOR_ENDED = `<task-notification>\n<task-id>monitor-1</task-id>\n<status>completed</status>\n<summary>Monitor "web main CI" stream ended</summary>\n<event>deploy SUCCESS</event>\n</task-notification>`
const SHELL_ENDED = `<task-notification>\n<task-id>shell-1</task-id>\n<output-file>shell-1.output</output-file>\n<status>completed</status>\n<summary>Background command "Wait for the deploy" completed (exit code 0)</summary>\n</task-notification>`
const TURN = { answer: 'Waiting for the CI.', durationMs: 5000, isAborted: false, turnId: 't1', reason: 'answer' } as const

const STARTING = { cwd: 'C:/work', surface: 'terminal', isInteractive: true } as const

type Refusal = { deny: string } | { isError: true } | Record<never, never>
type SessionOptions = {
  answer?: unknown
  lane?: Lane
  refusal?: Refusal
  env?: Record<string, string>
  registry?: () => RegistryRow[]
  config?: string
}

const registryPath = (row: RegistryRow) => `${REGISTRY}/${row.sessionId}.json`

function aWorkerSession(on: On, options: SessionOptions = {}) {
  const answer = options.answer ?? {}
  const lane = options.lane ?? WORKER_2
  const refusal: Refusal = options.refusal ?? {}
  const env = options.env ?? FACTORY_ENV
  const registry = options.registry ?? (() => [WORKER_ROW, ADVISER_ROW])
  const files: Record<string, string> = {
    [LANE_FILE]: JSON.stringify(lane),
    [`${FACTORY}/config.json`]: options.config ?? FACTORY_CONFIG,
  }
  const writes: string[] = []
  const logs: unknown[] = []
  const clock = { now: NOW }
  const textAt = (path: string) => {
    const held = files[path]
    if (held !== undefined) return held
    const row = registry().find(r => registryPath(r) === path)
    return row ? JSON.stringify(row) : ''
  }
  on('env.get', (_$, e) => ({ value: env[e.name] }))
  on('session.id', () => ({ value: 'w2' }))
  on('clock.now', () => ({ value: clock.now }))
  on('fs.list', () => ({ value: registry().map(row => ({ name: `${row.sessionId}.json`, kind: 'file' as const, size: 80, mtimeMs: NOW, isLink: false })) }))
  on('fs.read', (_$, e) => ({ value: textAt(asWritten(e.path)) }))
  on('fs.write', (_$, e) => {
    const path = asWritten(e.path)
    writes.push(path)
    files[path] = e.text
    return { value: undefined }
  })
  on('ui.log', (_$, e) => {
    logs.push(e)
    return { value: undefined }
  })
  on('classic.PreToolUse', () => ({}))
  on('tool.call', () => ('deny' in refusal ? refusal : { result: answer, ...refusal }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'factory' } }))
  on('ui.panes', () => ({ value: [] }))
  on('session.send', () => ({ isDelivered: true as const }))
  on('agent.list', () => ({ value: [] }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('turn.complete', () => ({ text: 'done' }))
  on('session.usage', () => ({ value: { id: 'w2', startedAt: NOW, context: { tokens: 182_000, window: 1_000_000, percent: 18 }, rateLimits: [], version: '2.1.327' } }))
  on('prompt.attachment', (_$, e) => ({ text: e.text }))
  return {
    laneFile: (path = LANE_FILE) => JSON.parse(files[asWritten(path)]!) as Lane,
    writeConfig: (text: string) => {
      files[`${FACTORY}/config.json`] = text
    },
    writes,
    logs,
    clock,
  }
}

test("leaves the lane file as it was when a tool result can't be read, and raises nothing", async ($, on) => {
  const selfPointing: { self?: unknown } = {}
  selfPointing.self = selfPointing
  const { laneFile } = aWorkerSession(on, { answer: selfPointing })

  const ran = await $.tool.call({ tool: 'Bash', command: 'gh pr view 47', description: 'View PR #47' })

  const returned = ran.result as { self?: unknown }
  expect(returned.self).toBe(returned)
  expect(laneFile()).toMatchObject({ pr: 47, prRepo: 'acme/web' })
})

test('writes the PR and its repo when a tool result holds a pull request address', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: { stdout: 'https://github.com/acme/api/pull/25\n' } })

  await $.tool.call({ tool: 'Bash', command: 'gh pr create --title "feat: x"', description: 'Open the PR' })

  expect(laneFile()).toMatchObject({ pr: 25, prRepo: 'acme/api' })
})

test('starts the whole lane clean when this session starts after an earlier session left it', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: LEFT_BY_AN_EARLIER_SESSION })

  await $.session.start(STARTING)

  const lane = laneFile()
  expect(lane).toMatchObject({ sessionId: 'w2', task: '', now: '', branch: '', pr: null, prRepo: null, ctx: null, state: 'idle' })
  expect(lane.subagents).toBeUndefined()
  expect(lane.tokens).toBeUndefined()
  expect(lane.window).toBeUndefined()
  expect(lane.sent).toBeUndefined()
})

test('starts the lane clean at the first report of a session when the lane file names no session', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: { stdout: '' }, lane: NAMING_NO_SESSION })

  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })

  expect(laneFile()).toMatchObject({ sessionId: 'w2', task: '', branch: '', pr: null, prRepo: null, ctx: null, now: 'Show working tree status', state: 'busy' })
})

test('keeps the task, branch, PR and repo this session set when the Board reloads', async ($, on) => {
  const { laneFile } = aWorkerSession(on)

  await $.session.start(STARTING)

  expect(laneFile()).toMatchObject({ task: 'add the login page', now: 'done', state: 'idle', ctx: 30, sessionId: 'w2', branch: 'feat/login-page', pr: 47, prRepo: 'acme/web' })
})

test('writes the context in tokens used and the window beside its percent when a turn ends', async ($, on) => {
  const { laneFile } = aWorkerSession(on)

  await $.turn.complete({ answer: 'Done.', durationMs: 5000, isAborted: false, turnId: 't1', reason: 'answer' })

  expect(laneFile()).toMatchObject({ ctx: 18, tokens: 182_000, window: 1_000_000 })
})

test('a background job notice leaves the task line as it was', async ($, on) => {
  const { laneFile } = aWorkerSession(on)

  await $.prompt.submit({ text: '<task-notification>\n<task-id>shell-2</task-id>\n<status>completed</status>\n</task-notification>', wait: false, origin: { kind: 'task-notification' } })

  expect(laneFile().task).toBe('add the login page')
})

test("another session's message leaves the task line as it was", async ($, on) => {
  const { laneFile } = aWorkerSession(on)

  await $.prompt.submit({ text: "Your turn: Worker-1's run has ended and its browser is closed.", wait: false, origin: { kind: 'peer-send-message' } })

  expect(laneFile().task).toBe('add the login page')
})

test('a message from the person becomes the task line', async ($, on) => {
  const { laneFile } = aWorkerSession(on)

  await $.prompt.submit({ text: 'add the login page\nwith the search box', wait: false, origin: { kind: 'composer' } })

  expect(laneFile().task).toBe('add the login page')
})

test('writes whom a message went to and when, never its text', async ($, on) => {
  const { laneFile } = aWorkerSession(on)

  await $.session.send({ to: 'Adviser', text: 'Your task: the secret plan', origin: { kind: 'model' } })

  expect(laneFile().sent).toEqual({ to: 'Adviser', at: NOW })
  expect(JSON.stringify(laneFile()).includes('secret')).toBe(false)
})

test('names the lane a message went to when it is addressed by its pipe', async ($, on) => {
  const { laneFile } = aWorkerSession(on)

  await $.session.send({ to: 'uds:\\\\.\\pipe\\LOCAL\\cc-msg-a1b2', text: 'Done.', origin: { kind: 'model' } })

  expect(laneFile().sent).toEqual({ to: 'Adviser', at: NOW })
})

test('writes no recipient for a message to someone outside the lanes', async ($, on) => {
  const { laneFile } = aWorkerSession(on)

  await $.session.send({ to: 'researcher', text: 'Look this up.', origin: { kind: 'model' } })

  expect(laneFile().sent).toBeUndefined()
})

test('lists a Monitor the session starts on its lane, with its description and start time', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: MONITOR_STARTED })

  await $.tool.call({ tool: 'Monitor', description: 'web main CI', command: 'gh run watch 1234567890', timeout_ms: 300000 })

  expect(laneFile().background).toEqual([{ id: 'monitor-1', kind: 'monitor', what: 'web main CI', startedAt: NOW }])
})

test('lists no Monitor whose start was denied', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: MONITOR_STARTED, refusal: { deny: 'denied' } })

  await $.tool.call({ tool: 'Monitor', description: 'web main CI', command: 'gh run watch 1234567890', timeout_ms: 300000 })

  expect(laneFile().background).toBeUndefined()
})

test('lists no Monitor whose start errored', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: MONITOR_STARTED, refusal: { isError: true } })

  await $.tool.call({ tool: 'Monitor', description: 'web main CI', command: 'gh run watch 1234567890', timeout_ms: 300000 })

  expect(laneFile().background).toBeUndefined()
})

test('lists a Monitor that a subagent starts', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: MONITOR_STARTED })

  await $.tool.call({ tool: 'Monitor', description: 'web main CI', command: 'gh run watch 1234567890', timeout_ms: 300000, agentId: 'agent-1' })

  expect(laneFile().background).toEqual([{ id: 'monitor-1', kind: 'monitor', what: 'web main CI', startedAt: NOW }])
})

test('lists a backgrounded Bash command as a shell, named by its description', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: SHELL_STARTED })

  await $.tool.call({ tool: 'Bash', command: 'gh run watch 1234567890', description: 'Wait for the deploy' })

  expect(laneFile().background).toEqual([{ id: 'shell-1', kind: 'shell', what: 'Wait for the deploy', startedAt: NOW }])
})

test('lists a backgrounded PowerShell command as a shell', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: SHELL_STARTED })

  await $.tool.call({ tool: 'PowerShell', command: 'Start-Sleep 600', description: 'Wait for the deploy' } as unknown as ToolCallArgs)

  expect(laneFile().background).toEqual([{ id: 'shell-1', kind: 'shell', what: 'Wait for the deploy', startedAt: NOW }])
})

test('lists a command the user moves to the background with Ctrl+B as a shell', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: { ...SHELL_STARTED, backgroundedByUser: true } })

  await $.tool.call({ tool: 'Bash', command: 'npm test', description: 'Run the tests' })

  expect(laneFile().background).toEqual([{ id: 'shell-1', kind: 'shell', what: 'Run the tests', startedAt: NOW }])
})

test('lists no shell for a foreground command', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: { stdout: 'clean', stderr: '', interrupted: false } })

  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })

  expect(laneFile().background).toBeUndefined()
})

test('lists a backgrounded Bash command that a subagent starts as a shell', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: SHELL_STARTED })

  await $.tool.call({ tool: 'Bash', command: 'gh run watch 1234567890', description: 'Wait for the deploy', agentId: 'agent-1' })

  expect(laneFile().background).toEqual([{ id: 'shell-1', kind: 'shell', what: 'Wait for the deploy', startedAt: NOW }])
})

test('lists a Workflow the session launches, named by its workflow', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: WORKFLOW_STARTED })

  await $.tool.call({ tool: 'Workflow' })

  expect(laneFile().background).toEqual([{ id: 'workflow-1', kind: 'workflow', what: 'web release', startedAt: NOW }])
})

test('lists no background task for a background agent, which shows as a subagent', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: { status: 'async_launched', agentId: 'agent-9', description: 'Worker-3 builder 9', prompt: 'Fix one load failure.', outputFile: 'C:/work/projects/agent-9.output' } })

  await $.tool.call({ tool: 'Agent', description: 'Worker-3 builder 9', prompt: 'Fix one load failure.', subagent_type: 'builder' })

  expect(laneFile().background ?? []).toEqual([])
})

test('a TaskStop call removes the Monitor it names by task_id', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { answer: { message: 'Successfully stopped task: monitor-1', task_id: 'monitor-1', task_type: 'local_bash', command: 'gh run watch 1234567890' }, lane: WATCHING })

  await $.tool.call({ tool: 'TaskStop', task_id: 'monitor-1' })

  expect(laneFile().background).toEqual([])
})

test('a TaskStop call that names its task by the older shell_id removes the Monitor too', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: WATCHING })

  await $.tool.call({ tool: 'TaskStop', shell_id: 'monitor-1' })

  expect(laneFile().background).toEqual([])
})

test('a TaskStop call removes a shell it names by task_id', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: SHELLING })

  await $.tool.call({ tool: 'TaskStop', task_id: 'shell-1' })

  expect(laneFile().background).toEqual([])
})

test('a TaskStop call a subagent makes removes the task it names', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: SHELLING })

  await $.tool.call({ tool: 'TaskStop', task_id: 'shell-1', agentId: 'agent-1' })

  expect(laneFile().background).toEqual([])
})

test('a TaskStop call that was denied leaves its task listed', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: WATCHING, refusal: { deny: 'denied' } })

  await $.tool.call({ tool: 'TaskStop', task_id: 'monitor-1' })

  expect(laneFile().background).toEqual([WATCH])
})

test('an ended Monitor notification removes its Monitor', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: WATCHING })

  await $.prompt.submit({ text: MONITOR_ENDED, wait: false, origin: { kind: 'task-notification' } })

  expect(laneFile().background).toEqual([])
})

test("a shell's completed notification removes the shell", async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: SHELLING })

  await $.prompt.submit({ text: SHELL_ENDED, wait: false, origin: { kind: 'task-notification' } })

  expect(laneFile().background).toEqual([])
})

test("a shell's completed notification that reaches a subagent as a queued command removes the shell", async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: SHELLING })

  await $.prompt.attachment({ type: 'queued_command', text: SHELL_ENDED, origin: { kind: 'engine' }, agentId: 'agent-1' })

  expect(laneFile().background).toEqual([])
})

test('a Monitor event that reaches a subagent as a queued command keeps its Monitor listed', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: WATCHING })

  await $.prompt.attachment({ type: 'queued_command', text: MONITOR_EVENT, origin: { kind: 'engine' }, agentId: 'agent-1' })

  expect(laneFile().background).toEqual([WATCH])
})

test("a shell's completed notification in an attachment of another type keeps the shell listed", async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: SHELLING })

  await $.prompt.attachment({ type: 'todo_reminder', text: SHELL_ENDED, origin: { kind: 'engine' }, agentId: 'agent-1' })

  expect(laneFile().background).toEqual([SHELL])
})

test('an expired Monitor notification removes its Monitor', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: WATCHING })

  await $.prompt.submit({ text: MONITOR_EXPIRED, wait: false, origin: { kind: 'task-notification' } })

  expect(laneFile().background).toEqual([])
})

test('a Monitor event that does not end the watch keeps its Monitor listed', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: WATCHING })

  await $.prompt.submit({ text: MONITOR_EVENT, wait: false, origin: { kind: 'task-notification' } })

  expect(laneFile().background).toEqual([WATCH])
})

test('a turn that ends with a Monitor still running reads monitoring, not done', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: WATCHING })

  await $.turn.complete(TURN)

  expect(laneFile()).toMatchObject({ now: 'monitoring', background: [WATCH] })
})

test('a turn that ends with a shell still running reads in background, not done', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: SHELLING })

  await $.turn.complete(TURN)

  expect(laneFile()).toMatchObject({ now: 'in background', background: [SHELL] })
})

test('a turn that ends with a Monitor and a shell running reads in background', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: { ...WORKER_2, background: [WATCH, SHELL] } })

  await $.turn.complete(TURN)

  expect(laneFile().now).toBe('in background')
})

test('a turn that ends with no background task running reads done', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: { ...WORKER_2, state: 'busy', now: 'npx vitest run' } })

  await $.turn.complete(TURN)

  expect(laneFile().now).toBe('done')
})

test('an interrupted turn reads interrupted, even with a background task running', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: WATCHING })

  await $.turn.complete({ ...TURN, isAborted: true })

  expect(laneFile().now).toBe('interrupted')
})

test('ending the session clears its background tasks', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: WATCHING })
  on('session.end', () => ({ sessionId: 'w2' }))

  await $.session.end({ reason: 'other', sessionId: 'w2', resume: { id: 'w2' } })

  expect(laneFile().background).toEqual([])
})

test('keeps the background tasks when the Board reloads the same session', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: WATCHING })

  await $.session.start(STARTING)

  expect(laneFile().background).toEqual([WATCH])
})

test('starts the lane with no background tasks when an earlier session left some', async ($, on) => {
  const { laneFile } = aWorkerSession(on, { lane: { ...WATCHING, sessionId: 'w9' } })

  await $.session.start(STARTING)

  expect(laneFile().background).toBeUndefined()
})

test('a session named by FACTORY_LANE reports when the registry does not name it', async ($, on) => {
  const session = aWorkerSession(on, { env: { ...FACTORY_ENV, FACTORY_LANE: 'Worker-1' }, registry: () => [] })

  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })

  expect(session.writes).toEqual([WORKER_1_FILE])
  expect(session.laneFile(WORKER_1_FILE)).toMatchObject({ name: 'Worker-1' })
})

test("the registry's name wins over FACTORY_LANE", async ($, on) => {
  const session = aWorkerSession(on, { env: { ...FACTORY_ENV, FACTORY_LANE: 'Worker-1' } })

  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })

  expect(session.writes).toEqual([LANE_FILE])
})

test('a failed registry read after a rename keeps the new name', async ($, on) => {
  let listing: () => RegistryRow[] = () => [{ ...WORKER_ROW, name: 'Worker-1' }]
  const session = aWorkerSession(on, { env: { ...FACTORY_ENV, FACTORY_LANE: 'Worker-1' }, registry: () => listing() })

  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })
  expect(session.writes).toEqual([WORKER_1_FILE])

  listing = () => [{ ...WORKER_ROW, name: 'Worker-2' }]
  session.clock.now += 31_000
  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })
  expect(session.writes).toEqual([WORKER_1_FILE, LANE_FILE])

  listing = () => {
    throw new Error('registry unavailable')
  }
  session.clock.now += 31_000
  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })

  expect(session.writes).toEqual([WORKER_1_FILE, LANE_FILE, LANE_FILE])
  expect(session.laneFile(LANE_FILE)).toMatchObject({ name: 'Worker-2' })
})

test("a config that can't be read for a while does not make a renamed session forget its name", async ($, on) => {
  let listing: () => RegistryRow[] = () => [{ ...WORKER_ROW, name: 'Worker-1' }]
  const session = aWorkerSession(on, { env: { ...FACTORY_ENV, FACTORY_LANE: 'Worker-1' }, registry: () => listing() })

  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })
  expect(session.writes).toEqual([WORKER_1_FILE])

  listing = () => [{ ...WORKER_ROW, name: 'Worker-2' }]
  session.clock.now += 31_000
  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })
  expect(session.writes).toEqual([WORKER_1_FILE, LANE_FILE])

  session.writeConfig('{')
  session.clock.now += 31_000
  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })
  expect(session.writes).toEqual([WORKER_1_FILE, LANE_FILE])

  session.writeConfig(FACTORY_CONFIG)
  listing = () => {
    throw new Error('registry unavailable')
  }
  session.clock.now += 31_000
  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })

  expect(session.writes).toEqual([WORKER_1_FILE, LANE_FILE, LANE_FILE])
  expect(session.laneFile(LANE_FILE)).toMatchObject({ name: 'Worker-2' })
})

test('a session with no factory writes nothing', async ($, on) => {
  const session = aWorkerSession(on, { env: { USERPROFILE: HOME } })

  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })

  expect(session.writes).toEqual([])
  expect(session.logs).toEqual([])
})

test('a registry name outside the lanes is ignored', async ($, on) => {
  const session = aWorkerSession(on, { registry: () => [{ ...WORKER_ROW, name: 'Nobody' }] })

  await $.tool.call({ tool: 'Bash', command: 'git status', description: 'Show working tree status' })

  expect(session.writes).toEqual([])
})
