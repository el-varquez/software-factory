import type { AgentInfo } from 'claude-code'

import type { Subagent } from '../types'

const RUNNING: ReadonlySet<AgentInfo['status']> = new Set(['pending', 'running', 'waiting'])

export function runningSubagents(agents: readonly AgentInfo[]): Subagent[] {
  return agents
    .filter(agent => agent.kind === 'local_agent' && RUNNING.has(agent.status))
    .map(agent => ({ id: agent.id, type: agent.type, model: agent.model ?? null, what: agent.description, startedAt: agent.startTime }))
}
