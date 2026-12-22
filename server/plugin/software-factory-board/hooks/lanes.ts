import type { EngineInterface } from 'claude-code'

import type { Lane, LaneName, PrRef, PullRequest, Registered } from '../types'
import type { Factory } from './factory'

export const SILENT_MS = 10 * 60 * 1000
export const BACKGROUND_STALE_MS = 60 * 60 * 1000

export const isLane = (name: string | null | undefined, lanes: readonly string[]): name is LaneName => name != null && lanes.includes(name)
export const laneFile = (dir: string, name: LaneName) => `${dir}/lanes/${name}.json`

export async function registryDirOf($: EngineInterface): Promise<string> {
  const configDir = await $.env.get('CLAUDE_CONFIG_DIR')
  if (configDir) return `${configDir}/sessions`
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''
  return `${home}/.claude/sessions`
}

async function readJson<T>($: EngineInterface, path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await $.fs.read(path)) as T
  } catch {
    return undefined
  }
}

export async function readRegistry($: EngineInterface): Promise<Registered[]> {
  const dir = await registryDirOf($)
  const files = (await $.fs.list(dir).catch(() => [])).filter(f => f.kind === 'file' && f.name.endsWith('.json'))
  const rows = await Promise.all(files.map(f => readJson<Partial<Registered> & { messagingSocketPath?: string }>($, `${dir}/${f.name}`)))
  return rows.flatMap(r => (r?.sessionId && r.name ? [{ sessionId: r.sessionId, name: r.name, status: r.status ?? 'idle', updatedAt: r.updatedAt ?? 0, ...(r.messagingSocketPath ? { socket: r.messagingSocketPath } : {}) }] : []))
}

const pipeIn = (address: string) => address.match(/cc-msg-[0-9a-f]+/i)?.[0]?.toLowerCase()

export async function laneAddressed($: EngineInterface, lanes: readonly string[], to: string): Promise<LaneName | null> {
  const named = lanes.find(name => name.toLowerCase() === to.trim().toLowerCase())
  if (named) return named
  const pipe = pipeIn(to)
  if (!pipe) return null
  const name = (await readRegistry($)).find(r => r.socket && pipeIn(r.socket) === pipe)?.name
  return isLane(name, lanes) ? name : null
}

export function readLane($: EngineInterface, dir: string, name: LaneName) {
  return readJson<Lane>($, laneFile(dir, name))
}

export async function readLanes($: EngineInterface, factory: Factory): Promise<Lane[]> {
  const lanes = await Promise.all(factory.lanes.map(name => readLane($, factory.dir, name)))
  return lanes.filter((l): l is Lane => l !== undefined)
}

const stripTags = (text: string) => text.replace(/<[^>]+>/g, '')
export const firstLine = (text: string) => stripTags(text).split('\n').map(l => l.trim()).find(Boolean) ?? ''
export const clip = (text: string, max = 80) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

export function briefOf(text: string): string | null {
  const line = firstLine(text)
  const match = line.match(/^your task:\s*(.+)$/i)
  return match?.[1] ? clip(match[1]) : null
}

export function branchIn(command: string): string | null {
  const match = command.match(/git (?:switch(?: -q)? -c|checkout -b|branch -m|push(?: -q)?(?: --force-with-lease)? -u origin)\s+([\w./-]+)/)
  return match?.[1] ?? null
}

export function prIn(text: string): { repo: string; number: number } | null {
  const url = text.match(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/)
  return url?.[1] && url[2] ? { repo: url[1], number: Number(url[2]) } : null
}

export const repoShort = (repo: string) => repo.replace(/^[^/]*\//, '')

const hasNumberOf = (lane: Lane) => (pr: PullRequest) => pr.number === lane.pr && (!lane.prRepo || pr.repo === lane.prRepo)

export function prOf(lane: Lane | undefined, prs: readonly PullRequest[]): PullRequest | undefined {
  if (!lane) return undefined
  const onBranch = lane.branch ? prs.find(pr => pr.branch === lane.branch) : undefined
  if (onBranch || lane.pr == null) return onBranch
  const sameNumber = prs.filter(hasNumberOf(lane))
  return lane.prRepo || sameNumber.length === 1 ? sameNumber[0] : undefined
}

const isLanePr = (lane: Lane) => (pr: PrRef) => pr.number === lane.pr && pr.repo === lane.prRepo

export const prMerged = (lane: Lane | undefined, merged: readonly PrRef[]) =>
  lane?.pr != null && !!lane.prRepo && merged.some(isLanePr(lane))

export const asksQuestion = (text: string) => stripTags(text).split('\n').some(line => /\?\s*\**\s*$/.test(line.trim()))

export type LaneView = 'busy' | 'idle' | 'waiting' | 'running' | 'silent' | 'offline'

const hasRunningWork = (lane: Lane | undefined, now: number) =>
  ((lane?.background?.length ?? 0) > 0 || (lane?.subagents?.length ?? 0) > 0) && now - (lane?.lastSeen ?? 0) <= BACKGROUND_STALE_MS

export const backgroundStepOf = (items: readonly { kind: string }[]): 'monitoring' | 'in background' =>
  items.every(item => item.kind === 'monitor') ? 'monitoring' : 'in background'

export const runningStepOf = (subagents: readonly unknown[], background: readonly { kind: string }[]): 'waiting on subagents' | 'monitoring' | 'in background' =>
  subagents.length ? 'waiting on subagents' : backgroundStepOf(background)

export function viewOf(lane: Lane | undefined, registered: Registered | undefined, now: number): LaneView {
  if (!registered) return 'offline'
  const lastHeard = Math.max(lane?.lastSeen ?? 0, registered.updatedAt)
  const isBusy = registered.status === 'busy' || lane?.state === 'busy'
  if (isBusy && now - lastHeard > SILENT_MS) return 'silent'
  if (registered.status === 'busy') return 'busy'
  if (lane?.state === 'waiting') return 'waiting'
  if (lane?.state === 'busy') return 'busy'
  return hasRunningWork(lane, now) ? 'running' : 'idle'
}
