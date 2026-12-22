import { nextLaneChangeOf } from './read.js'
import { nextChangeOf } from './screen.js'

export const HOME = '\x1b[H'
export const ERASE_LINE = '\x1b[K'
export const CLEAR = `${HOME}\x1b[2J`
export const SETTLE_MS = 50
export const RAM_MS = 5_000
export const GITHUB_MS = 60_000
export const RAM_STEP_MB = 100

export const systemClock = {
  now: () => Date.now(),
  after(ms, fn) {
    const timer = setTimeout(fn, ms)
    return { cancel: () => clearTimeout(timer) }
  },
  every(ms, fn) {
    const timer = setInterval(fn, ms)
    return { cancel: () => clearInterval(timer) }
  },
}

const frameOf = lines => HOME + lines.map(line => ERASE_LINE + line).join('\n')

export function createScreenWriter(write) {
  let shown = null
  let clearFirst = false
  return {
    show(lines) {
      const frame = frameOf(lines)
      if (frame === shown) return
      write(clearFirst ? CLEAR + frame : frame)
      shown = frame
      clearFirst = false
    },
    forget() {
      shown = null
      clearFirst = true
    },
  }
}

export function settled(task, clock, settleMs) {
  let waiting = null
  let running = false
  let again = false

  async function run() {
    waiting = null
    running = true
    try {
      await task()
    } finally {
      running = false
      if (again) {
        again = false
        request()
      }
    }
  }

  function request() {
    if (running) again = true
    else waiting ??= clock.after(settleMs, run)
  }

  return request
}

export function createFolderWatch({ dir, accepts, onChange, watch }) {
  let watcher = null
  const close = () => {
    watcher?.close()
    watcher = null
  }
  return {
    ensure() {
      if (watcher) return false
      try {
        watcher = watch(dir, (_, name) => {
          if (name == null || accepts(name)) onChange()
        })
      } catch {
        return false
      }
      watcher.on('error', close)
      return true
    },
  }
}

export function createAlarm(clock) {
  let timer = null
  return {
    set(at, ring) {
      timer?.cancel()
      timer = Number.isFinite(at) ? clock.after(Math.max(0, at - clock.now()), ring) : null
    },
  }
}

export function keptRamOf(kept, sampled) {
  if (kept == null || sampled == null) return sampled
  return Math.abs(sampled - kept) >= RAM_STEP_MB ? sampled : kept
}

export function startFeed({ clock, readLocal, readGitHub, sampleRam, folders, watch, show }) {
  const timeAlarm = createAlarm(clock)
  const laneAlarm = createAlarm(clock)
  let local = null
  let github = null
  let ramMb = sampleRam()

  function draw() {
    if (!local) return
    const now = clock.now()
    const data = { ...local, ramMb, github }
    show(data, now)
    timeAlarm.set(nextChangeOf(data, now), draw)
  }

  const readFiles = settled(
    async () => {
      local = await readLocal(clock.now())
      laneAlarm.set(nextLaneChangeOf(local.lanes, clock.now()), readFiles)
      draw()
    },
    clock,
    SETTLE_MS,
  )

  async function readGitHubNow() {
    github = await readGitHub()
    draw()
  }

  const watches = folders.map(({ dir, names }) => createFolderWatch({ dir, accepts: name => names.includes(name), onChange: readFiles, watch }))
  const watchAll = () => watches.map(each => each.ensure()).includes(true)

  function sample() {
    const kept = keptRamOf(ramMb, sampleRam())
    if (kept !== ramMb) {
      ramMb = kept
      draw()
    }
    if (watchAll()) readFiles()
  }

  watchAll()
  readFiles()
  void readGitHubNow()
  clock.every(RAM_MS, sample)
  clock.every(GITHUB_MS, () => void readGitHubNow())

  return { redraw: draw }
}

export function startLive({ screen, write, ...feed }) {
  const writer = createScreenWriter(write)
  const board = startFeed({ ...feed, show: (data, now) => writer.show(screen(data, now)) })
  return {
    resize() {
      writer.forget()
      board.redraw()
    },
  }
}
