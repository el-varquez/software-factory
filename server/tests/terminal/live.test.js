import assert from 'node:assert/strict'
import { test } from 'node:test'

import { SILENT_MS } from '../../plugin/software-factory-board/hooks/lanes.ts'
import { CLEAR, ERASE_LINE, GITHUB_MS, HOME, RAM_MS, SETTLE_MS, createAlarm, createFolderWatch, createScreenWriter, keptRamOf, settled, startFeed, startLive } from '../../src/terminal/live.js'
import { SUBAGENT_STALE_MS, laneOf } from '../../src/terminal/read.js'
import { screenOf } from '../../src/terminal/screen.js'

const SECOND = 1000
const MINUTE = 60 * SECOND
const NOW = Date.parse('2026-12-07T05:15:02Z')
const LANES = ['Worker-1', 'Worker-2']
const LANES_DIR = 'home/.factory/lanes'
const FACTORY_DIR = 'home/.factory'
const FOLDERS = [
  { dir: LANES_DIR, names: ['Worker-1.json', 'Worker-2.json'] },
  { dir: FACTORY_DIR, names: ['status.json'] },
]
const GITHUB = { checkedAt: NOW, open: [], merged: [] }

const flush = () => new Promise(resolve => setImmediate(resolve))

function fakeClock(start = NOW) {
  let now = start
  let order = 0
  const timers = new Set()
  const add = (ms, fn, every) => {
    const timer = { at: now + ms, fn, every, order: order++ }
    timers.add(timer)
    return { cancel: () => timers.delete(timer) }
  }
  const nextDue = end => [...timers].filter(timer => timer.at <= end).sort((a, b) => a.at - b.at || a.order - b.order)[0]
  return {
    now: () => now,
    after: (ms, fn) => add(ms, fn, null),
    every: (ms, fn) => add(ms, fn, ms),
    async advance(ms) {
      const end = now + ms
      await flush()
      for (let due = nextDue(end); due; due = nextDue(end)) {
        now = due.at
        if (due.every) due.at += due.every
        else timers.delete(due)
        due.fn()
        await flush()
      }
      now = end
    },
    async advanceTo(at) {
      await this.advance(at - now)
    },
    oneShots: () => [...timers].filter(timer => !timer.every).map(timer => timer.at),
  }
}

function fakeFolders(missing = []) {
  const gone = new Set(missing)
  const open = new Map()
  const watch = (dir, listener) => {
    if (gone.has(dir)) throw Object.assign(new Error(`ENOENT: no such file or directory, watch '${dir}'`), { code: 'ENOENT' })
    const watcher = {
      closed: false,
      errors: [],
      on(event, fn) {
        if (event === 'error') this.errors.push(fn)
        return this
      },
      close() {
        this.closed = true
      },
    }
    open.set(dir, { watcher, listener })
    return watcher
  }
  const live = dir => (open.has(dir) && !open.get(dir).watcher.closed ? open.get(dir) : null)
  return {
    watch,
    change: (dir, name) => live(dir)?.listener('change', name),
    fail: dir => live(dir).watcher.errors.forEach(fn => fn(new Error(`EPERM: operation not permitted, watch '${dir}'`))),
    appear: dir => gone.delete(dir),
    watching: dir => live(dir) !== null,
  }
}

const laneText = fields => JSON.stringify({ state: 'idle', task: 'add the login page', now: 'turn complete', branch: '', pr: null, ctx: 40, lastSeen: NOW - 30 * MINUTE, ...fields })

const FULL_CLEAR = '\x1b[2J'

const inPlace = lines => `${HOME}${lines.map(line => `${ERASE_LINE}${line}`).join('\n')}`

const linesOfData = data => [...data.lanes.map(lane => `${lane.name} ${lane.view} ${lane.subagents.length}`), `RAM ${data.ramMb}`, `GitHub ${data.github ? 'read' : '-'}`]

function liveBoard({ disk = { 'Worker-1': laneText(), 'Worker-2': laneText() }, missing = [], ram = 4000, screen = linesOfData } = {}) {
  const clock = fakeClock()
  const folders = fakeFolders(missing)
  const counts = { local: 0, github: 0 }
  const written = []
  const state = { disk, ram }
  const board = startLive({
    clock,
    readLocal: async now => {
      counts.local++
      const lanes = Object.entries(state.disk).map(([name, text]) => laneOf(name, text, now, LANES))
      return { lanes, status: { kind: 'missing' }, sprint: { kind: 'missing' }, notes: [], ramMb: 1 }
    },
    readGitHub: async () => {
      counts.github++
      return GITHUB
    },
    sampleRam: () => state.ram,
    screen,
    write: text => written.push({ at: clock.now(), text }),
    folders: FOLDERS,
    watch: folders.watch,
  })
  return { board, clock, folders, counts, written, state, last: () => written.at(-1)?.text ?? '' }
}

test('the screen is written only when its lines differ from the last ones written', () => {
  const written = []
  const screen = createScreenWriter(text => written.push(text))

  screen.show(['FACTORY BOARD', 'Worker-1 busy'])
  screen.show(['FACTORY BOARD', 'Worker-1 busy'])
  screen.show(['FACTORY BOARD', 'Worker-1 idle'])

  assert.deepEqual(written, [inPlace(['FACTORY BOARD', 'Worker-1 busy']), inPlace(['FACTORY BOARD', 'Worker-1 idle'])])
})

test('a redraw is written in place: home, then each row erased from its first column and written, and never a full clear', () => {
  const written = []
  const screen = createScreenWriter(text => written.push(text))

  screen.show(['FACTORY BOARD', 'Worker-1 busy · 10 s'])
  screen.show(['FACTORY BOARD', 'Worker-1 busy · 9 s'])

  assert.equal(written[1], '\x1b[H\x1b[KFACTORY BOARD\n\x1b[KWorker-1 busy · 9 s')
  for (const text of written) assert.equal(text.includes(FULL_CLEAR), false)
})

test("a redraw with its codes stripped is the screen's rows character for character, a row that fills the width included", () => {
  const data = { lanes: [], status: { kind: 'missing' }, sprint: { kind: 'missing' }, notes: [], ramMb: 4000, workers: ['Worker-1', 'Worker-2'], github: null }
  const { lines } = screenOf(data, NOW, { columns: 120, rows: 40, color: false })
  const written = []
  const screen = createScreenWriter(text => written.push(text))

  screen.show(lines)

  const rows = written[0].slice(HOME.length).split('\n')
  assert.ok(lines.some(line => [...line].length === 120))
  assert.equal(rows.length, 40)
  for (const row of rows) assert.ok(row.startsWith(ERASE_LINE), row)
  assert.deepEqual(rows.map(row => row.slice(ERASE_LINE.length)), lines)
})

test('after forget the screen is cleared whole once and the same lines are written again', () => {
  const written = []
  const screen = createScreenWriter(text => written.push(text))

  screen.show(['FACTORY BOARD'])
  screen.forget()
  screen.show(['FACTORY BOARD'])
  screen.show(['FACTORY BOARD', 'Worker-1 busy'])

  assert.deepEqual(written, [inPlace(['FACTORY BOARD']), `${CLEAR}${inPlace(['FACTORY BOARD'])}`, inPlace(['FACTORY BOARD', 'Worker-1 busy'])])
})

test('a burst of requests makes one run once the burst settles', async () => {
  const clock = fakeClock()
  let runs = 0
  const request = settled(async () => runs++, clock, SETTLE_MS)

  request()
  request()
  await clock.advance(SETTLE_MS - 1)
  request()
  assert.equal(runs, 0)
  await clock.advance(1)
  assert.equal(runs, 1)
  await clock.advance(MINUTE)
  assert.equal(runs, 1)
})

test('requests during a run make one more run after it settles, never two at once', async () => {
  const clock = fakeClock()
  let runs = 0
  let running = 0
  let most = 0
  let finish = () => {}
  const request = settled(
    () => {
      runs++
      most = Math.max(most, ++running)
      return new Promise(resolve => {
        finish = () => {
          running--
          resolve()
        }
      })
    },
    clock,
    SETTLE_MS,
  )

  request()
  await clock.advance(SETTLE_MS)
  request()
  request()
  await clock.advance(3 * SETTLE_MS)
  assert.equal(runs, 1)
  finish()
  await clock.advance(SETTLE_MS)
  assert.equal(runs, 2)
  finish()
  await clock.advance(MINUTE)
  assert.equal(runs, 2)
  assert.equal(most, 1)
})

test("a folder watch calls back for its own files' names, and for a change that names no file", () => {
  const folders = fakeFolders()
  let changes = 0
  const lanes = createFolderWatch({ dir: LANES_DIR, accepts: name => name === 'Worker-1.json', onChange: () => changes++, watch: folders.watch })

  assert.equal(lanes.ensure(), true)
  folders.change(LANES_DIR, 'Worker-1.json')
  folders.change(LANES_DIR, 'Worker-1.json.tmp')
  folders.change(LANES_DIR, 'Worker-2.json')
  folders.change(LANES_DIR, null)

  assert.equal(changes, 2)
  assert.equal(lanes.ensure(), false)
})

test('a folder that is not there yet, or a watch that dies, starts on the next ensure', () => {
  const folders = fakeFolders([LANES_DIR])
  let changes = 0
  const lanes = createFolderWatch({ dir: LANES_DIR, accepts: () => true, onChange: () => changes++, watch: folders.watch })

  assert.equal(lanes.ensure(), false)
  folders.appear(LANES_DIR)
  assert.equal(lanes.ensure(), true)
  folders.fail(LANES_DIR)
  assert.equal(folders.watching(LANES_DIR), false)
  assert.equal(lanes.ensure(), true)
  folders.change(LANES_DIR, 'Worker-1.json')

  assert.equal(changes, 1)
})

test('an alarm rings once at its moment; set again, it moves; with no moment it is off', async () => {
  const clock = fakeClock()
  const rang = []
  const alarm = createAlarm(clock)
  const ring = () => rang.push(clock.now())

  alarm.set(NOW + 5 * SECOND, ring)
  alarm.set(NOW + 2 * SECOND, ring)
  await clock.advance(10 * SECOND)
  assert.deepEqual(rang, [NOW + 2 * SECOND])

  alarm.set(clock.now() + SECOND, ring)
  alarm.set(Infinity, ring)
  assert.deepEqual(clock.oneShots(), [])

  alarm.set(clock.now() - SECOND, ring)
  await clock.advance(0)
  assert.deepEqual(rang, [NOW + 2 * SECOND, NOW + 10 * SECOND])
})

test('the RAM drawn moves only when a sample is 100 MB or more from it', () => {
  assert.equal(keptRamOf(4000, 4099), 4000)
  assert.equal(keptRamOf(4000, 3901), 4000)
  assert.equal(keptRamOf(4000, 4100), 4100)
  assert.equal(keptRamOf(4000, 3900), 3900)
  assert.equal(keptRamOf(null, 4000), 4000)
  assert.equal(keptRamOf(4000, null), null)
  assert.equal(keptRamOf(null, null), null)
})

test('starts with one read of the files and one of GitHub, and draws both', async () => {
  const { clock, counts, folders, last } = liveBoard()

  await clock.advance(SECOND)

  assert.deepEqual(counts, { local: 1, github: 1 })
  assert.equal(last(), inPlace(['Worker-1 idle 0', 'Worker-2 idle 0', 'RAM 4000', 'GitHub read']))
  for (const { dir } of FOLDERS) assert.equal(folders.watching(dir), true, dir)
})

test('with nothing changing it reads no file and writes nothing; GitHub is read once a minute', async () => {
  const { clock, counts, written } = liveBoard()
  await clock.advance(SECOND)
  const writes = written.length

  await clock.advance(10 * MINUTE)

  assert.equal(counts.local, 1)
  assert.equal(counts.github, 1 + 10)
  assert.equal(written.length, writes)
  assert.equal(GITHUB_MS, MINUTE)
})

test('a watched file that changes is read once its burst settles, and drawn only if the screen changed', async () => {
  const { clock, counts, folders, written, state, last } = liveBoard()
  await clock.advance(SECOND)
  const writes = written.length

  folders.change(LANES_DIR, 'Worker-1.json')
  folders.change(LANES_DIR, 'Worker-1.json')
  folders.change(LANES_DIR, 'Worker-2.json')
  await clock.advance(SETTLE_MS)
  assert.equal(counts.local, 2)
  assert.equal(written.length, writes)

  state.disk['Worker-1'] = laneText({ state: 'busy', lastSeen: clock.now() })
  folders.change(LANES_DIR, 'Worker-1.json')
  await clock.advance(SETTLE_MS)
  assert.equal(counts.local, 3)
  assert.equal(last(), inPlace(['Worker-1 busy 0', 'Worker-2 idle 0', 'RAM 4000', 'GitHub read']))
  for (const { text } of written) assert.equal(text.includes(FULL_CLEAR), false)
})

test('status.json is read on change; other names in that folder are not', async () => {
  const { clock, counts, folders } = liveBoard()
  await clock.advance(SECOND)

  folders.change(FACTORY_DIR, 'status.json')
  await clock.advance(SECOND)
  assert.equal(counts.local, 2)

  folders.change(FACTORY_DIR, 'lanes')
  folders.change(FACTORY_DIR, 'status.json.bak')
  await clock.advance(SECOND)
  assert.equal(counts.local, 2)
})

test('a busy lane is read again the moment it turns silent, and not before', async () => {
  const seen = NOW - 2 * MINUTE
  const { clock, counts, last } = liveBoard({ disk: { 'Worker-1': laneText({ state: 'busy', lastSeen: seen }) } })
  await clock.advance(SECOND)

  await clock.advanceTo(seen + SILENT_MS)
  assert.equal(counts.local, 1)
  assert.match(last(), /Worker-1 busy/)

  await clock.advance(1 + SETTLE_MS)
  assert.equal(counts.local, 2)
  assert.match(last(), /Worker-1 silent/)
})

test("a lane reads running while its subagents are fresh, and idle once they go stale and leave the screen", async () => {
  const seen = NOW - 50 * MINUTE
  const subagents = [{ id: 'a7', type: 'builder', model: 'model-a', what: 'slice B', startedAt: seen }]
  const { clock, counts, last } = liveBoard({ disk: { 'Worker-1': laneText({ lastSeen: seen, subagents }) } })
  await clock.advance(SECOND)
  assert.match(last(), /Worker-1 running 1/)

  await clock.advanceTo(seen + SUBAGENT_STALE_MS + 1 + SETTLE_MS)

  assert.equal(counts.local, 2)
  assert.match(last(), /Worker-1 idle 0/)
})

test('RAM is sampled every 5 s and drawn only when it moves 100 MB or more', async () => {
  const { clock, written, state, last } = liveBoard({ ram: 4000 })
  await clock.advance(SECOND)
  const writes = written.length

  state.ram = 4099
  await clock.advance(RAM_MS)
  assert.equal(written.length, writes)

  state.ram = 3900
  await clock.advance(RAM_MS)
  assert.equal(written.length, writes + 1)
  assert.match(last(), /RAM 3900/)
  assert.equal(RAM_MS, 5 * SECOND)
})

test('a folder not there at the start is watched once it appears, on the next 5 s tick, and read then', async () => {
  const { clock, counts, folders } = liveBoard({ missing: [LANES_DIR] })
  await clock.advance(SECOND)
  assert.equal(folders.watching(LANES_DIR), false)

  folders.appear(LANES_DIR)
  await clock.advance(RAM_MS)
  assert.equal(folders.watching(LANES_DIR), true)
  assert.equal(counts.local, 2)

  folders.change(LANES_DIR, 'Worker-1.json')
  await clock.advance(SETTLE_MS)
  assert.equal(counts.local, 3)
})

test('a watch that dies is started again on the next 5 s tick, with one read for what it missed', async () => {
  const { clock, counts, folders } = liveBoard()
  await clock.advance(SECOND)

  folders.fail(FACTORY_DIR)
  assert.equal(folders.watching(FACTORY_DIR), false)
  await clock.advance(RAM_MS)

  assert.equal(folders.watching(FACTORY_DIR), true)
  assert.equal(counts.local, 2)
  await clock.advance(RAM_MS)
  assert.equal(counts.local, 2)
})

test('resize clears the screen whole and writes the same frame again', async () => {
  const { board, clock, written } = liveBoard()
  await clock.advance(SECOND)
  const writes = written.length

  board.resize()

  assert.equal(written.length, writes + 1)
  assert.equal(written.at(-1).text, `${CLEAR}${written.at(-2).text}`)
})

test('a drawn time is redrawn at the moment its text changes, and only then', async () => {
  const minuteOf = now => new Date(now).toISOString().slice(11, 16)
  const { clock, written } = liveBoard({ disk: {}, screen: (data, now) => [minuteOf(now)] })

  await clock.advance(3 * MINUTE)

  const minute = Date.parse('2026-12-07T05:16:00Z')
  assert.deepEqual(
    written.map(({ at }) => at),
    [NOW + SETTLE_MS, minute, minute + MINUTE, minute + 2 * MINUTE],
  )
})

function feedBoard({ readLocal, ram = 4000 } = {}) {
  const clock = fakeClock()
  const folders = fakeFolders()
  const counts = { local: 0, github: 0 }
  const shown = []
  const state = { ram }
  const feed = startFeed({
    clock,
    readLocal:
      readLocal ??
      (async () => {
        counts.local++
        return { lanes: [], status: { kind: 'missing' }, sprint: { kind: 'missing' }, notes: [], ramMb: 1 }
      }),
    readGitHub: async () => {
      counts.github++
      return GITHUB
    },
    sampleRam: () => state.ram,
    folders: FOLDERS,
    watch: folders.watch,
    show: (data, now) => shown.push({ at: clock.now(), now, data }),
  })
  return { feed, clock, folders, counts, shown, state }
}

test('a feed shows nothing before its first read of the files, even after GitHub has been read', async () => {
  const { clock, counts, shown } = feedBoard({ readLocal: () => new Promise(() => {}) })

  await clock.advance(2 * MINUTE)

  assert.equal(counts.github, 3)
  assert.deepEqual(shown, [])
})

test('a feed shows once after the first read of the files, with the files, GitHub and RAM it has, at that moment', async () => {
  const { clock, shown } = feedBoard()

  await clock.advance(SECOND)

  assert.equal(shown.length, 1)
  assert.equal(shown[0].at, NOW + SETTLE_MS)
  assert.equal(shown[0].now, NOW + SETTLE_MS)
  assert.equal(shown[0].data.github, GITHUB)
  assert.equal(shown[0].data.ramMb, 4000)
  assert.deepEqual(shown[0].data.sprint, { kind: 'missing' })
})

test('a feed shows once for each settled burst of file changes', async () => {
  const { clock, counts, folders, shown } = feedBoard()
  await clock.advance(SECOND)

  folders.change(LANES_DIR, 'Worker-1.json')
  folders.change(LANES_DIR, 'Worker-2.json')
  folders.change(FACTORY_DIR, 'status.json')
  await clock.advance(SETTLE_MS)

  assert.equal(counts.local, 2)
  assert.deepEqual(
    shown.map(({ at }) => at),
    [NOW + SETTLE_MS, NOW + SECOND + SETTLE_MS],
  )
})

test('a feed shows once for each GitHub read, a minute apart', async () => {
  const { clock, counts, shown } = feedBoard()
  await clock.advance(SECOND)

  await clock.advanceTo(NOW + GITHUB_MS)

  assert.equal(counts.github, 2)
  assert.equal(shown.at(-1).at, NOW + GITHUB_MS)
  assert.equal(shown.at(-1).data.github, GITHUB)
})

test('a feed shows at the moment a drawn time changes, and not between', async () => {
  const { clock, shown } = feedBoard()
  const minute = Date.parse('2026-12-07T05:16:00Z')

  await clock.advanceTo(minute - 1)
  assert.deepEqual(
    shown.map(({ at }) => at),
    [NOW + SETTLE_MS],
  )

  await clock.advanceTo(minute)
  assert.deepEqual(
    shown.map(({ at }) => at),
    [NOW + SETTLE_MS, minute],
  )
})

test('a feed shows for a RAM move of 100 MB or more, and not for a smaller one', async () => {
  const { clock, shown, state } = feedBoard()
  await clock.advance(SECOND)
  const count = shown.length

  state.ram = 4099
  await clock.advance(RAM_MS)
  assert.equal(shown.length, count)

  state.ram = 3900
  await clock.advance(RAM_MS)
  assert.equal(shown.length, count + 1)
  assert.equal(shown.at(-1).data.ramMb, 3900)
})

test('redraw shows the same data again at the current time', async () => {
  const { feed, clock, shown } = feedBoard()
  await clock.advance(SECOND)
  const count = shown.length

  feed.redraw()

  assert.equal(shown.length, count + 1)
  assert.equal(shown.at(-1).at, NOW + SECOND)
  assert.deepEqual(shown.at(-1).data, shown.at(-2).data)
})
