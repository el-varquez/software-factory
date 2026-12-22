import type { BackgroundTask } from '../types'
import { backgroundStepOf, clip, firstLine } from './lanes'

const MONITOR_TOOL = 'Monitor'
const WORKFLOW_TOOL = 'Workflow'
const SHELL_TOOLS: readonly string[] = ['Bash', 'PowerShell']
export const TASK_STOP_TOOL = 'TaskStop'

const WHAT_MAX = 80
const EXPIRED_EVENT = '[Monitor expired'
const TASK_ID = /<task-id>([^<]+)<\/task-id>/
const EVENT = /<event>([\s\S]*?)<\/event>/

const nonEmptyString = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

const fieldOf = (record: unknown, key: string): unknown => (typeof record === 'object' && record !== null ? (record as Record<string, unknown>)[key] : undefined)

const whatOf = (text: string | null): string => (text ? clip(firstLine(text), WHAT_MAX) : '')

const taskOf = (kind: BackgroundTask['kind'], id: string | null, what: string, startedAt: number): BackgroundTask | null => (id ? { id, kind, what, startedAt } : null)

export function backgroundTaskOf(tool: string, input: Record<string, unknown>, result: unknown, startedAt: number): BackgroundTask | null {
  if (tool === MONITOR_TOOL) return taskOf('monitor', nonEmptyString(fieldOf(result, 'taskId')), whatOf(nonEmptyString(input.description)), startedAt)
  if (SHELL_TOOLS.includes(tool)) return taskOf('shell', nonEmptyString(fieldOf(result, 'backgroundTaskId')), whatOf(nonEmptyString(input.description) ?? nonEmptyString(input.command)), startedAt)
  if (tool === WORKFLOW_TOOL) return taskOf('workflow', nonEmptyString(fieldOf(result, 'taskId')), whatOf(nonEmptyString(fieldOf(result, 'workflowName'))), startedAt)
  return null
}

export function stoppedTaskId(input: Record<string, unknown>): string | null {
  return nonEmptyString(input.task_id) ?? nonEmptyString(input.shell_id)
}

export function endedTaskId(notification: string): string | null {
  const id = TASK_ID.exec(notification)?.[1]?.trim()
  if (!id) return null
  const event = EVENT.exec(notification)?.[1]?.trimStart() ?? ''
  return notification.includes('<status>') || event.startsWith(EXPIRED_EVENT) ? id : null
}

export const isRefused = (ran: object): boolean => ('deny' in ran && Boolean(ran.deny)) || ('isError' in ran && Boolean(ran.isError))

export const withoutTask = (tasks: BackgroundTask[] | undefined, id: string): BackgroundTask[] => (tasks ?? []).filter(task => task.id !== id)

export const finishedStep = (tasks: BackgroundTask[] | undefined): 'monitoring' | 'in background' | 'done' => (tasks?.length ? backgroundStepOf(tasks) : 'done')
