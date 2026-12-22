import { expect, test } from 'claude-code/testing'

import { STATUS_STALE_MS, isStale, statusFileOf, statusOf } from '../hooks/status'

const EXAMPLE = {
  updatedAt: '2026-12-22T07:40:00Z',
  slot: { holder: 'Worker-2', what: '#52 merge run' },
  queue: [
    { holder: 'Worker-2', what: '#54 merge run' },
    { holder: 'Worker-1', what: '#51 merge run' },
  ],
}

const written = (change: Record<string, unknown>) => JSON.stringify({ ...EXAMPLE, ...change })

test('reads the status file, and says missing or unreadable instead of guessing', async () => {
  expect(statusFileOf('C:/work/projects/.factory')).toBe('C:/work/projects/.factory/status.json')
  expect(statusOf(JSON.stringify(EXAMPLE))).toEqual({
    kind: 'read',
    updatedAt: Date.parse('2026-12-22T07:40:00Z'),
    slot: { holder: 'Worker-2', what: '#52 merge run' },
    queue: [
      { holder: 'Worker-2', what: '#54 merge run' },
      { holder: 'Worker-1', what: '#51 merge run' },
    ],
  })
  const slotFreeNobodyWaits = { updatedAt: EXAMPLE.updatedAt, slot: null }
  expect(statusOf(JSON.stringify(slotFreeNobodyWaits))).toMatchObject({ kind: 'read', slot: null, queue: [] })
  const noSlotNoQueue = { updatedAt: EXAMPLE.updatedAt }
  expect(statusOf(JSON.stringify(noSlotNoQueue))).toMatchObject({ kind: 'read', slot: null, queue: [] })

  expect(statusOf(undefined)).toEqual({ kind: 'missing' })
  const sprintLeftOver = written({ sprint: { name: 'Example sprint', done: 'six' }, pieces: 'not a list' })
  expect(statusOf(sprintLeftOver)).toEqual(statusOf(JSON.stringify(EXAMPLE)))

  for (const text of ['', '{', '[]', written({ updatedAt: 'yesterday' }), written({ slot: 'Worker-2' }), written({ queue: [{ holder: 'Worker-2' }] })]) {
    expect(statusOf(text)).toEqual({ kind: 'unreadable' })
  }

  const read = statusOf(JSON.stringify(EXAMPLE))
  const writtenAt = Date.parse(EXAMPLE.updatedAt)
  expect(isStale(read, writtenAt + STATUS_STALE_MS)).toBe(false)
  expect(isStale(read, writtenAt + STATUS_STALE_MS + 1)).toBe(true)
  expect(isStale({ kind: 'missing' }, writtenAt + STATUS_STALE_MS * 10)).toBe(false)
  expect(isStale({ kind: 'unreadable' }, writtenAt + STATUS_STALE_MS * 10)).toBe(false)
})
