import { expect, test } from 'claude-code/testing'

import type { BackgroundTask } from '../types'
import { backgroundTaskOf, endedTaskId, finishedStep, isRefused, stoppedTaskId, withoutTask } from '../hooks/background'
import { backgroundStepOf } from '../hooks/lanes'

const NOW = 1_800_000_000_000
const WATCH: BackgroundTask = { id: 'monitor-1', kind: 'monitor', what: 'web main CI', startedAt: NOW }
const OTHER: BackgroundTask = { id: 'monitor-2', kind: 'monitor', what: 'PR #54 and #55 merge state', startedAt: NOW }
const SHELL: BackgroundTask = { id: 'shell-1', kind: 'shell', what: 'Wait for the deploy', startedAt: NOW }
const WORKFLOW: BackgroundTask = { id: 'workflow-1', kind: 'workflow', what: 'web release', startedAt: NOW }

const MONITOR_RECORD = { taskId: 'monitor-1', timeoutMs: 1_800_000, persistent: false }
const SHELL_RECORD = { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'shell-1', backgroundOutputPath: 'C:\\out\\shell-1.output' }
const WORKFLOW_RECORD = { status: 'async_launched', taskId: 'workflow-1', workflowName: 'web release' }

const EVENT = (taskId: string) =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<summary>Monitor event: "web main CI"</summary>\n<event>main CI 1234567890: success</event>\n</task-notification>`

const ENDED = (taskId: string) =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>toolu_1</tool-use-id>\n<output-file>${taskId}.output</output-file>\n<status>completed</status>\n<summary>Monitor "web main CI" stream ended</summary>\n<event>deploy SUCCESS</event>\n</task-notification>`

const SHELL_ENDED = `<task-notification>\n<task-id>shell-1</task-id>\n<output-file>shell-1.output</output-file>\n<status>completed</status>\n<summary>Background command "Wait for the deploy" completed (exit code 0)</summary>\n</task-notification>`

const EXPIRED = (taskId: string) =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<summary>Monitor event: "PR #54 and #55 merge state"</summary>\n<event>[Monitor expired after 30m with 3 events delivered. Re-arm it if you still need the watch.]</event>\n</task-notification>`

test('a Monitor record becomes a monitor task named by its description, from its start', async () => {
  expect(backgroundTaskOf('Monitor', { description: 'web main CI' }, MONITOR_RECORD, NOW)).toEqual(WATCH)
})

test('a Monitor without a description is named by nothing', async () => {
  expect(backgroundTaskOf('Monitor', {}, MONITOR_RECORD, NOW)).toEqual({ ...WATCH, what: '' })
})

test('a Monitor is named by the first line of its description', async () => {
  expect(backgroundTaskOf('Monitor', { description: 'web\nmain CI' }, MONITOR_RECORD, NOW)?.what).toBe('web')
})

test('a record with no task id starts no task', async () => {
  expect(backgroundTaskOf('Monitor', { description: 'web main CI' }, {}, NOW)).toBe(null)
  expect(backgroundTaskOf('Monitor', { description: 'web main CI' }, { taskId: '' }, NOW)).toBe(null)
  expect(backgroundTaskOf('Monitor', { description: 'web main CI' }, 'monitor-1', NOW)).toBe(null)
})

test('a backgrounded Bash command is a shell task named by its description', async () => {
  expect(backgroundTaskOf('Bash', { command: 'gh run watch 1234567890', description: 'Wait for the deploy' }, SHELL_RECORD, NOW)).toEqual(SHELL)
})

test('a backgrounded command with no description is named by the first line of its command', async () => {
  expect(backgroundTaskOf('Bash', { command: 'npm run build\nnpm test' }, SHELL_RECORD, NOW)?.what).toBe('npm run build')
})

test('a backgrounded PowerShell command and one the user moves to the background with Ctrl+B are shell tasks too', async () => {
  expect(backgroundTaskOf('PowerShell', { command: 'Start-Sleep 600', description: 'Wait for the deploy' }, SHELL_RECORD, NOW)).toEqual(SHELL)
  expect(backgroundTaskOf('Bash', { command: 'npm test', description: 'Wait for the deploy' }, { ...SHELL_RECORD, backgroundedByUser: true }, NOW)).toEqual(SHELL)
})

test('a foreground command starts no task', async () => {
  expect(backgroundTaskOf('Bash', { command: 'git status', description: 'Show working tree status' }, { stdout: 'clean', stderr: '', interrupted: false }, NOW)).toBe(null)
})

test('a Workflow launch is a workflow task named by its workflow', async () => {
  expect(backgroundTaskOf('Workflow', {}, WORKFLOW_RECORD, NOW)).toEqual(WORKFLOW)
  expect(backgroundTaskOf('Workflow', {}, { taskId: 'workflow-1' }, NOW)?.what).toBe('')
  expect(backgroundTaskOf('Workflow', {}, { status: 'async_launched' }, NOW)).toBe(null)
})

test('other tools start no task', async () => {
  expect(backgroundTaskOf('Read', { file_path: 'a.ts' }, { taskId: 'monitor-1' }, NOW)).toBe(null)
})

test('a denied or errored call was not answered', async () => {
  expect(isRefused({ result: MONITOR_RECORD, deny: { reason: 'blocked' } })).toBe(true)
  expect(isRefused({ result: 'failed', isError: true })).toBe(true)
  expect(isRefused({ result: MONITOR_RECORD })).toBe(false)
})

test('a TaskStop names the task it stops by task_id, or by the older shell_id', async () => {
  expect(stoppedTaskId({ tool: 'TaskStop', task_id: 'monitor-1' })).toBe('monitor-1')
  expect(stoppedTaskId({ tool: 'TaskStop', shell_id: 'monitor-1' })).toBe('monitor-1')
  expect(stoppedTaskId({ tool: 'TaskStop' })).toBe(null)
})

test('an ended or expired notification names its task, a plain event names none', async () => {
  expect(endedTaskId(ENDED('monitor-1'))).toBe('monitor-1')
  expect(endedTaskId(EXPIRED('monitor-2'))).toBe('monitor-2')
  expect(endedTaskId(EVENT('monitor-1'))).toBe(null)
  expect(endedTaskId('a note with no task')).toBe(null)
})

test("a shell's completed notification names its task", async () => {
  expect(endedTaskId(SHELL_ENDED)).toBe('shell-1')
})

test('removing a task keeps the others, and an absent list stays empty', async () => {
  expect(withoutTask([WATCH, OTHER], 'monitor-1')).toEqual([OTHER])
  expect(withoutTask([WATCH], 'monitor-2')).toEqual([WATCH])
  expect(withoutTask(undefined, 'monitor-1')).toEqual([])
})

test('the step reads monitoring for monitors only, and in background once a shell or workflow runs', async () => {
  expect(backgroundStepOf([WATCH, OTHER])).toBe('monitoring')
  expect(backgroundStepOf([WATCH, SHELL])).toBe('in background')
  expect(backgroundStepOf([WORKFLOW])).toBe('in background')
})

test('a turn that ends with a task running is monitoring or in background, otherwise done', async () => {
  expect(finishedStep([WATCH])).toBe('monitoring')
  expect(finishedStep([SHELL])).toBe('in background')
  expect(finishedStep([])).toBe('done')
  expect(finishedStep(undefined)).toBe('done')
})
