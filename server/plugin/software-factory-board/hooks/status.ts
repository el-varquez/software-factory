import type { EngineInterface } from 'claude-code'

import type { Slot, StatusFile } from '../types'

export const STATUS_STALE_MS = 30 * 60 * 1000

export const statusFileOf = (dir: string) => `${dir}/status.json`

const UNREADABLE: StatusFile = { kind: 'unreadable' }

type Loose = Record<string, unknown>

const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value)

const isSlot = (value: unknown): value is Slot => isRecord(value) && typeof value.holder === 'string' && typeof value.what === 'string'

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function statusOf(text: string | undefined): StatusFile {
  if (text === undefined) return { kind: 'missing' }
  const file = parsed(text)
  if (!isRecord(file)) return UNREADABLE
  const updatedAt = typeof file.updatedAt === 'string' ? Date.parse(file.updatedAt) : NaN
  const slot = file.slot ?? null
  const queue = file.queue ?? []
  if (!Number.isFinite(updatedAt)) return UNREADABLE
  if (slot !== null && !isSlot(slot)) return UNREADABLE
  if (!Array.isArray(queue) || !queue.every(isSlot)) return UNREADABLE
  return { kind: 'read', updatedAt, slot: slot ? { holder: slot.holder, what: slot.what } : null, queue: queue.map(({ holder, what }) => ({ holder, what })) }
}

export async function readStatus($: EngineInterface, dir: string): Promise<StatusFile> {
  const text = await $.fs.read(statusFileOf(dir)).catch(() => undefined)
  return statusOf(text)
}

export const isStale = (status: StatusFile, now: number) => status.kind === 'read' && now - status.updatedAt > STATUS_STALE_MS
