import assert from 'node:assert/strict'
import { test } from 'node:test'

import { STATUS_STALE_MS } from '../../plugin/software-factory-board/hooks/status.ts'
import { nextChangeOf, screenOf } from '../../src/terminal/screen.js'

process.env.TZ = 'UTC'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const NOW = Date.UTC(2026, 10, 20, 13, 15, 2)
const WEB = 'acme/web'
const API = 'acme/api'
const DOCS = 'acme/docs'
const LANE_ORDER = ['Orchestrator', 'Adviser', 'Worker-1', 'Worker-2', 'Worker-3', 'Reviewer']
const modelId = family => `claude-${family}-5-5`

const GREEN = '\x1b[38;2;22;198;12m'
const GRAY = '\x1b[38;2;138;138;138m'
const MUTED = '\x1b[38;2;168;168;168m'
const YELLOW = '\x1b[38;2;249;241;165m'
const RED = '\x1b[38;2;231;72;86m'
const PINK = '\x1b[38;2;242;162;232m'
const TEXT = '\x1b[38;2;204;204;204m'
const DIM = '\x1b[38;2;110;110;110m'
const WHITE = '\x1b[38;2;255;255;255m'
const BLUE = '\x1b[38;2;59;120;255m'
const DARK = '\x1b[38;2;58;58;58m'
const BUSY_BORDER = '\x1b[38;2;46;94;46m'
const BOLD = '\x1b[1m'
const RESET = '\x1b[0m'

const sp = count => ' '.repeat(count)
const utcTime = (hours, minutes) => Date.UTC(2026, 10, 20, hours, minutes)
const MIDNIGHT = utcTime(0, 0)
const plain = line => line.replace(/\x1b\[[0-9;]*m/g, '')

function lane(name, fields = {}) {
  return { name, view: 'busy', task: '', now: '', branch: '', pr: null, prRepo: null, ctx: null, lastSeen: NOW, subagents: [], background: [], ...fields }
}

function subagent(type, model, what, startedAt) {
  return { id: `${type}-${startedAt}`, type, model, what, startedAt }
}

const sprintPiece = (name, wave, branch, fields = {}) => ({ name, wave, repo: WEB, branch, published: null, ...fields })
const mergedPr = (repo, number, branch, mergedAt = NOW - 2 * DAY) => ({ repo, number, title: `feat: ${branch}`, branch, mergedAt })

function openPr(repo, number, title, fields = {}) {
  return { repo, number, title, branch: `feat/pr-${number}`, isDraft: false, author: 'ana-dev', createdAt: NOW - HOUR, ci: { kind: 'none' }, ...fields }
}

function mockupData() {
  return {
    workers: ['Worker-1', 'Worker-2', 'Worker-3'],
    factoryDir: '~/.factory',
    lanes: [
      lane('Orchestrator', { task: 'Routing wave 4 slot · Worker-2', now: 'SendMessage', ctx: 62 }),
      lane('Adviser', {
        task: 'Account reset plan, revision 2',
        now: 'checking the plan',
        ctx: 48,
        subagents: [subagent('plan-builder', modelId('opus'), 'account-reset.md', NOW - 6 * MINUTE)],
      }),
      lane('Worker-1', {
        task: 'P7 Login · slices B and C',
        now: 'make checks',
        branch: 'feat/login',
        pr: 69,
        prRepo: WEB,
        ctx: 41,
        subagents: [
          subagent('builder', modelId('opus'), 'slice B · login form', NOW - 4 * MINUTE),
          subagent('builder', modelId('opus'), 'slice C · login state', NOW - 2 * MINUTE),
        ],
      }),
      lane('Worker-2', {
        task: 'P8 Dashboard · slice A',
        now: 'vitest dashboard.db.test.ts',
        branch: 'feat/dashboard',
        pr: 70,
        prRepo: WEB,
        ctx: 35,
        lastSeen: NOW - 12 * SECOND,
        subagents: [subagent('Explore', modelId('sonnet'), 'callers of createdDate', NOW - 100 * SECOND)],
      }),
      lane('Worker-3', { view: 'idle', task: 'Dependabot PR #54 in api, checked', now: 'turn complete', ctx: 22, lastSeen: NOW - 9 * MINUTE }),
      lane('Reviewer', {
        task: 'Reviewing #69 at a1b2c3d',
        now: 'waiting on its reviewer',
        pr: 69,
        prRepo: WEB,
        ctx: 57,
        subagents: [subagent('pr-reviewer', modelId('opus'), '#69 at a1b2c3d', NOW - 5 * MINUTE)],
      }),
    ],
    status: {
      kind: 'read',
      updatedAt: utcTime(13, 15),
      slot: { holder: 'Worker-2', what: 'dashboard db tests' },
      queue: [{ holder: 'Worker-1', what: '#69 merge run' }],
    },
    sprint: {
      kind: 'read',
      name: 'Sprint 4 · Customers',
      pieces: [
        sprintPiece('Design sample', 1, 'feat/design-sample', { repo: 'design-sample', published: '2026-11-19' }),
        sprintPiece('Customers tables', 1, 'feat/customers-tables'),
        sprintPiece('Button stack', 1, 'feat/button-stack'),
        sprintPiece('Profile image, resizable', 2, 'feat/profile-image', { repo: DOCS }),
        sprintPiece('Search for documents', 2, 'feat/document-search'),
        sprintPiece('Pages for documents', 2, 'feat/document-pages'),
        sprintPiece('Order search', 3, 'feat/order-search'),
        sprintPiece('Customer orders', 3, 'feat/customer-orders'),
        sprintPiece('Settings', 3, 'feat/settings'),
        sprintPiece('Login', 4, 'feat/login'),
        sprintPiece('Dashboard', 4, 'feat/dashboard'),
        sprintPiece('Account reset', 5, 'feat/account-reset'),
        sprintPiece('Account menu', 5, 'feat/account-menu'),
        sprintPiece('Undo for customers', 6, 'feat/customer-undo'),
        sprintPiece('Customer cycle test', 7, 'feat/customer-cycle-test'),
      ],
      skipped: 0,
    },
    notes: [
      { at: utcTime(13, 12), who: 'Release', what: 'web deployed after main CI', color: 'green' },
      { at: utcTime(13, 6), who: 'Worker-1', what: 'asked for the slot', color: 'yellow' },
      { at: utcTime(13, 2), who: 'Adviser', what: 'handed Dashboard to Worker-2', color: null },
    ],
    ramMb: 3482,
    github: {
      checkedAt: NOW,
      open: [
        openPr(WEB, 69, 'feat: Login, as in the design v2', {
          branch: 'feat/login',
          isDraft: true,
          createdAt: NOW - 25 * MINUTE,
          ci: { kind: 'running', since: NOW - 2 * MINUTE },
        }),
        openPr(WEB, 70, 'feat: Dashboard, five charts and a list', {
          branch: 'feat/dashboard',
          isDraft: true,
          createdAt: NOW - 40 * MINUTE,
          ci: { kind: 'failed', job: 'test', finishedAt: utcTime(13, 10) },
        }),
        openPr(API, 54, 'chore(deps): bump nodemailer to 10.6.0', {
          branch: 'dependabot/npm_and_yarn/nodemailer-10.6.0',
          author: 'app/dependabot',
          createdAt: NOW - 2 * HOUR,
          ci: { kind: 'passed', billedMinutes: 5, finishedAt: utcTime(11, 20) },
        }),
        openPr(WEB, 18, 'chore(main): release 0.2.0', {
          branch: 'release-please--branches--main',
          author: 'app/github-actions',
          createdAt: NOW - 9 * DAY,
          ci: { kind: 'approval' },
        }),
        openPr(API, 27, 'chore: release main', {
          branch: 'release-please--branches--main',
          author: 'app/github-actions',
          createdAt: NOW - 9 * DAY,
          ci: { kind: 'approval' },
        }),
      ],
      merged: [
        { repo: WEB, number: 64, title: 'feat: Settings, as in the design v1', branch: 'feat/settings', mergedAt: utcTime(13, 14) },
        { repo: WEB, number: 63, title: 'feat: Customer orders', branch: 'feat/customer-orders', mergedAt: NOW - DAY },
        mergedPr(WEB, 62, 'feat/order-search'),
        mergedPr(WEB, 61, 'feat/document-pages'),
        mergedPr(WEB, 60, 'feat/document-search'),
        mergedPr(WEB, 59, 'feat/customers-tables'),
        mergedPr(WEB, 58, 'feat/button-stack'),
        mergedPr(DOCS, 23, 'feat/profile-image'),
      ],
    },
  }
}

function quietData() {
  const data = mockupData()
  for (const each of data.lanes) each.subagents = []
  data.notes = []
  data.github = null
  return data
}

const laneNamed = (data, name) => data.lanes.find(each => each.name === name)

const RUN_LINE = /^ {17}(running|waiting for a turn)/

function withNoRuns(data) {
  data.status = { ...data.status, slot: null, queue: [] }
  return data
}
const draw = (data, { columns = 200, rows = 51, color = false } = {}) => screenOf(data, NOW, { columns, rows, color })
const linesOf = (data, size) => draw(data, size).lines
const leftOf = line => line.slice(0, 135).trimEnd()
const openPrsTop = lines => lines.findIndex(line => line.startsWith('  OPEN PRS'))

function needOf(data) {
  const lines = linesOf(data, { rows: 100 })
  return lines.slice(0, -2).findLastIndex(line => line !== '') + 1 + 2
}

function cardLine(lines, name, offset) {
  const index = LANE_ORDER.indexOf(name)
  const tops = lines.flatMap((line, row) => (line.startsWith('  ╭') ? [row] : []))
  const column = 2 + (index % 3) * 45
  return lines[tops[Math.floor(index / 3)] + offset].slice(column, column + 43)
}

const prLabelOf = (lines, name) => cardLine(lines, name, 4).match(/^│ \S+ {2}(.+?) {3,}ctx /)[1]
const seenOf = (lines, name) => cardLine(lines, name, 4).match(/ctx \S+ {2}(.+) │$/)[1]

function recentColumn(lines) {
  const top = openPrsTop(lines)
  return lines
    .slice(top + 1, -2)
    .filter(line => line.length > 138)
    .map(line => line.slice(138))
}

const prRowOf = (lines, number) => lines.find(line => (line.startsWith('  web') || line.startsWith('  api')) && line.slice(20, 24).trim() === `#${number}`)

function prColumnsOf(line) {
  return {
    repo: line.slice(2, 18).trim(),
    number: line.slice(20, 24).trim(),
    title: line.slice(26, 83).trim(),
    by: line.slice(85, 95).trim(),
    state: line.slice(97, 102).trim(),
    ci: line.slice(104, 127).trim(),
    age: line.slice(129, 135).trim(),
  }
}

const TOP = `╭${'─'.repeat(41)}╮`
const BOTTOM = `╰${'─'.repeat(41)}╯`
const DASHES = `│ ${'┄'.repeat(39)} │`
const BLANK = `│${sp(41)}│`
const topWith = text => `╭─ ${text} ${'─'.repeat(38 - text.length)}╮`
const WORKER_2_TOP = topWith('running · dashboard db tests')
const WORKER_1_TOP = topWith('waiting for a turn · #69 merge run')

const SAMPLE = [
  `  FACTORY BOARD${sp(153)}Fri 20 Nov 2026 · 13:15 · live`,
  '  Sprint 4 · Customers ██████░░░░ 9/15    Slot Worker-2 · dashboard db tests    Queue Worker-1    Subagents 5 running    RAM 3.4 GB free',
  '',
  `  SESSIONS  5 busy · 1 idle · 5 subagents${sp(97)}SPRINT 4 · CUSTOMERS  9 done · 2 building · 4 to go`,
  `  ${TOP}  ${TOP}  ${WORKER_1_TOP}   ╭${'─'.repeat(58)}╮`,
  `  │ ● Orchestrator${sp(21)}busy │  │ ● Adviser${sp(26)}busy │  │ ● Worker-1${sp(25)}busy │   │    Piece${sp(18)}Status${sp(20)}Wave │`,
  `  │ Routing wave 4 slot · Worker-2${sp(10)}│  │ Account reset plan, revision 2${sp(10)}│  │ P7 Login · slices B and C${sp(15)}│   │ ${'─'.repeat(56)} │`,
  `  │ now SendMessage${sp(25)}│  │ now checking the plan${sp(19)}│  │ now make checks${sp(25)}│   │ ✓  Design sample${sp(10)}published${sp(17)}w1   │`,
  `  │ —  —${sp(23)}ctx 62%  now │  │ —  —${sp(23)}ctx 48%  now │  │ feat/login  #69 draft${sp(6)}ctx 41%  now │   │ ✓  Customers tables${sp(7)}merged #59${sp(16)}w1   │`,
  `  ${DASHES}  ${DASHES}  ${DASHES}   │ ✓  Button stack${sp(11)}merged #58${sp(16)}w1   │`,
  `  │ no subagents${sp(28)}│  │ ↳ plan-builder Opus account-rese… 6 min │  │ ↳ builder Opus Login · slice B ·… 4 min │   │ ✓  Profile image, resiz…  merged #23${sp(16)}w2   │`,
  `  ${BLANK}  ${BLANK}  │ ↳ builder Opus Login · slice C ·… 2 min │   │ ✓  Search for documents${sp(3)}merged #60${sp(16)}w2   │`,
  `  ${BOTTOM}  ${BOTTOM}  ${BOTTOM}   │ ✓  Pages for documents${sp(4)}merged #61${sp(16)}w2   │`,
  `  ${WORKER_2_TOP}  ${TOP}  ${TOP}   │ ✓  Order search${sp(11)}merged #62${sp(16)}w3   │`,
  `  │ ● Worker-2${sp(25)}busy │  │ ○ Worker-3${sp(25)}idle │  │ ● Reviewer${sp(25)}busy │   │ ✓  Customer orders${sp(8)}merged #63${sp(16)}w3   │`,
  `  │ P8 Dashboard · slice A${sp(18)}│  │ Dependabot PR #54 in api, checked${sp(7)}│  │ Reviewing #69 at a1b2c3d${sp(16)}│   │ ✓  Settings${sp(15)}merged #64${sp(16)}w3   │`,
  `  │ now vitest dashboard.db.test.ts${sp(9)}│  │ now done${sp(32)}│  │ now waiting on its reviewer${sp(13)}│   │ ◐  Login${sp(18)}in review #69${sp(13)}w4   │`,
  `  │ feat/dashboa…  #70 draft${sp(3)}ctx 35%  now │  │ —  —${sp(21)}ctx 22%  9 min │  │ —  #69 draft${sp(15)}ctx 57%  now │   │ ◐  Dashboard${sp(14)}in review #70${sp(13)}w4   │`,
  `  ${DASHES}  ${DASHES}  ${DASHES}   │ ○  Account reset${sp(10)}waiting${sp(19)}w5   │`,
  `  │ ↳ Explore Sonnet callers of crea… 1 min │  │ no subagents${sp(28)}│  │ ↳ pr-reviewer Opus #69 (Login)    5 min │   │ ○  Account menu${sp(11)}waiting${sp(19)}w5   │`,
  `  ${BOTTOM}  ${BOTTOM}  ${BOTTOM}   │ ○  Undo for customers${sp(5)}waiting${sp(19)}w6   │`,
  `${sp(138)}│ ○  Customer cycle test    waiting${sp(19)}w7   │`,
  `${sp(138)}╰${'─'.repeat(58)}╯`,
  '',
  `  OPEN PRS  5 open · 1 running · 1 failed${sp(97)}RECENT`,
  `  Repo${sp(14)}PR${sp(4)}Title${sp(54)}By${sp(10)}State  CI${sp(23)}Age${sp(6)}13:14  Reviewer${sp(4)}merged #64 Settings`,
  `  ${'─'.repeat(133)}   13:12  Release${sp(5)}web deployed after main CI`,
  `  web${sp(15)}#69${sp(3)}feat: Login, as in the design v2${sp(27)}Worker-1${sp(4)}draft  ◌ running · 2 min${sp(8)}25 min${sp(3)}13:10  CI${sp(10)}#70 Dashboard failed · test`,
  `  web${sp(15)}#70${sp(3)}feat: Dashboard, five charts and a list${sp(20)}Worker-2${sp(4)}draft  ✗ failed · test${sp(10)}40 min${sp(3)}13:06  Worker-1${sp(4)}asked for the slot`,
  `  api${sp(15)}#54${sp(3)}chore(deps): bump nodemailer to 10.6.0${sp(21)}Dependabot  ready  ✓ passed · 5 billed min  2 h${sp(6)}13:04  Adviser${sp(5)}started a plan-builder`,
  `  web${sp(15)}#18${sp(3)}chore(main): release 0.2.0${sp(33)}release${sp(5)}ready  ⏸ waits for approval${sp(5)}9 d${sp(6)}13:02  Adviser${sp(5)}handed Dashboard to Worker-2`,
  `  api${sp(15)}#27${sp(3)}chore: release main${sp(40)}release${sp(5)}ready  ⏸ waits for approval${sp(5)}9 d`,
]

const FOOTER = [
  `  ${'─'.repeat(196)}`,
  `  Reads ~/.factory (lanes, subagents, sprint) and GitHub · no Claude session, no tokens${sp(97)}Ctrl+C to quit`,
]

test('200x51 draws layout 1: the mockup sample line for line, the blank rows, then the footer', () => {
  const { layout, lines } = draw(mockupData())

  assert.equal(layout, 1)
  assert.equal(lines.length, 51)
  assert.deepEqual(lines.slice(0, 24), SAMPLE.slice(0, 24))
  assert.deepEqual(lines.slice(24, 32).map(leftOf), SAMPLE.slice(24, 32).map(leftOf))
  assert.deepEqual(lines.slice(32, 49), Array(17).fill(''))
  assert.deepEqual(lines.slice(49), FOOTER)
})

test('there is no limits row', () => {
  const lines = linesOf(mockupData())

  assert.ok(!lines.some(line => /⏱|📅|💳|Credits|Week/.test(line)))
  assert.equal(lines[48], '')
})

test('OPEN PRS and RECENT draw the sample bottom rows when the data holds the mockup recent lines', () => {
  const data = mockupData()
  for (const each of data.lanes) each.subagents = []
  laneNamed(data, 'Adviser').subagents = [subagent('plan-builder', modelId('opus'), 'account-reset.md', utcTime(13, 4))]

  const lines = linesOf(data)
  const top = openPrsTop(lines)

  assert.deepEqual(lines.slice(top, top + 8), SAMPLE.slice(24, 32))
})

test('the mockup data needs 34 rows, and 205x51 and 190x51 also draw layout 1', () => {
  assert.equal(needOf(mockupData()), 34)
  assert.equal(draw(mockupData(), { columns: 205 }).layout, 1)
  assert.equal(draw(mockupData(), { columns: 190 }).layout, 1)
})

test('200 x (need - 1) with Recent taller than the PRs drops Recent: layout 2, the PRs keep the left column', () => {
  const data = mockupData()
  data.github.open = data.github.open.slice(0, 1)
  const need = needOf(data)

  const { layout, lines } = draw(data, { rows: need - 1 })

  assert.equal(draw(data, { rows: need }).layout, 1)
  assert.equal(layout, 2)
  assert.equal(lines.length, need - 1)
  assert.ok(!lines.some(line => line.includes('RECENT')))
  const header = lines.findIndex(line => line.startsWith('  Repo'))
  assert.equal(lines[header], `  Repo${sp(14)}PR${sp(4)}Title${sp(54)}By${sp(10)}State  CI${sp(23)}Age`)
  assert.equal(lines[header + 1], `  ${'─'.repeat(133)}`)
})

test('170x51 draws layout 3, with the sessions as rows', () => {
  const { layout, lines } = draw(mockupData(), { columns: 170 })

  assert.equal(layout, 3)
  assert.equal(lines.length, 51)
  assert.ok(lines.some(line => line.startsWith('  ● Worker-1')))
  assert.ok(!lines.some(line => line.startsWith('  ╭')))
})

test('200x20 cuts the lines above the rule, ends the last kept line with …, and keeps the rule and the footer on rows 19 and 20', () => {
  const { layout, lines } = draw(mockupData(), { rows: 20 })

  assert.equal(layout, 3)
  assert.equal(lines.length, 20)
  assert.ok(lines[17].endsWith('…'))
  assert.deepEqual(lines.slice(18), FOOTER)
})

test('six workers fit as rows when the window is small', () => {
  const workers = ['Worker-1', 'Worker-2', 'Worker-3', 'Worker-4', 'Worker-5', 'Worker-6']
  const data = mockupData()
  data.workers = workers
  data.lanes = [laneNamed(data, 'Orchestrator'), laneNamed(data, 'Adviser'), ...workers.map(name => lane(name)), laneNamed(data, 'Reviewer')]
  const { layout, lines } = draw(data, { columns: 120, rows: 40 })

  assert.equal(layout, 3)
  assert.equal(lines.length, 40)
  for (const name of workers) assert.ok(lines.some(line => line.startsWith(`  ● ${name}`)))
})

test('the lanes keep the order of the data', () => {
  const data = mockupData()
  data.lanes = [...data.lanes].reverse()
  const lines = linesOf(data)
  const firstCardRow = lines.findIndex(line => line.startsWith(`  ${TOP}`))

  assert.ok(lines[firstCardRow + 1].startsWith('  │ ● Reviewer'))
})

test('every line fits its window without the colour codes, and lines.length equals rows, at any size', () => {
  const data = mockupData()
  laneNamed(data, 'Orchestrator').task = 'x'.repeat(300)
  laneNamed(data, 'Worker-1').branch = `feat/${'y'.repeat(100)}`
  laneNamed(data, 'Adviser').subagents[0].what = 'w'.repeat(200)
  data.notes.push({ at: utcTime(13, 13), who: 'Orchestrator', what: 'z'.repeat(200), color: null })
  data.github.open[0].title = 't'.repeat(300)
  data.github.open[1].ci.job = 'j'.repeat(100)
  data.sprint.pieces[0].name = 's'.repeat(100)

  for (const [columns, rows] of [[200, 51], [205, 51], [190, 51], [180, 51], [170, 51], [200, 20], [120, 30], [80, 24], [40, 5]]) {
    const { lines } = draw(data, { columns, rows, color: true })
    assert.equal(lines.length, rows, `${columns}x${rows}`)
    for (const line of lines) assert.ok(plain(line).length <= columns, `${columns}x${rows}: ${plain(line)}`)
  }
})

test('color: false writes no escape code; color: true writes 24-bit colours and bold around the same text', () => {
  const colored = linesOf(mockupData(), { color: true })
  const uncolored = linesOf(mockupData())

  assert.ok(uncolored.every(line => !line.includes('\x1b')))
  assert.deepEqual(colored.map(plain), uncolored)
  assert.ok(colored[0].startsWith(`  ${WHITE}${BOLD}FACTORY BOARD${RESET}`))
  assert.ok(colored[0].endsWith(`${GRAY}Fri 20 Nov 2026 · 13:15 · live${RESET}`))
  assert.ok(colored[4].startsWith(`  ${BUSY_BORDER}╭`))
})

test('header line 1: FACTORY BOARD, then the local time to the minute and live', () => {
  const before = process.env.TZ
  process.env.TZ = 'America/New_York'
  try {
    assert.equal(linesOf(mockupData())[0], SAMPLE[0].replace('13:15', '08:15'))
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
})

test('the bar has 10 cells: █ for each full tenth, one partial from ▏▎▍▌▋▊▉, ░ for the rest', () => {
  const barLine = (done, total) => {
    const data = mockupData()
    const pieces = Array.from({ length: total }, (_, index) => sprintPiece(`Piece ${index}`, 1, `feat/piece-${index}`, index < done ? { published: '2026-11-19' } : {}))
    data.sprint = { ...data.sprint, pieces }
    return linesOf(data)[1]
  }

  assert.ok(barLine(9, 15).startsWith('  Sprint 4 · Customers ██████░░░░ 9/15    '))
  assert.ok(barLine(1, 3).startsWith('  Sprint 4 · Customers ███▎░░░░░░ 1/3    '))
  assert.ok(barLine(47, 80).startsWith('  Sprint 4 · Customers █████▉░░░░ 47/80    '))
  assert.ok(barLine(1, 80).startsWith('  Sprint 4 · Customers ▏░░░░░░░░░ 1/80    '))
  assert.ok(barLine(15, 15).startsWith('  Sprint 4 · Customers ██████████ 15/15    '))
  assert.ok(barLine(0, 0).startsWith('  Sprint 4 · Customers ░░░░░░░░░░ 0/0    '))
})

test('header line 2 takes the sprint from sprint.json: its name and the derived counts, or a notice in their place', () => {
  const data = mockupData()
  assert.ok(linesOf(data)[1].startsWith('  Sprint 4 · Customers ██████░░░░ 9/15    Slot '))

  data.sprint = { kind: 'missing' }
  assert.equal(linesOf(data)[1], '  No sprint file yet.    Slot Worker-2 · dashboard db tests    Queue Worker-1    Subagents 5 running    RAM 3.4 GB free')
  assert.ok(linesOf(data, { color: true })[1].includes(`${GRAY}No sprint file yet.${RESET}`))

  data.sprint = { kind: 'unreadable' }
  assert.equal(linesOf(data)[1], "  The sprint file can't be read.    Slot Worker-2 · dashboard db tests    Queue Worker-1    Subagents 5 running    RAM 3.4 GB free")
  assert.ok(linesOf(data, { color: true })[1].includes(`${YELLOW}The sprint file can't be read.${RESET}`))
})

test('header line 2 colours the label gray, the sprint name white, the bar green on dark, the slot yellow and RAM green', () => {
  const line = linesOf(mockupData(), { color: true })[1]

  assert.ok(line.includes(`${GRAY}Sprint ${RESET}${WHITE}4 · Customers${RESET}`))
  assert.ok(line.includes(`${GREEN}██████${RESET}${DARK}░░░░${RESET} ${WHITE}9/15${RESET}`))
  assert.ok(line.includes(`${GRAY}Slot ${RESET}${YELLOW}Worker-2 · dashboard db tests${RESET}`))
  assert.ok(line.includes(`${GRAY}RAM ${RESET}${GREEN}3.4 GB free${RESET}`))
})

test('header line 2: Slot free, the queue holders joined by commas or —, and RAM —', () => {
  const data = mockupData()
  data.status.slot = null
  data.status.queue = [{ holder: 'Worker-1', what: 'a' }, { holder: 'Worker-3', what: 'b' }]
  data.ramMb = null

  assert.equal(linesOf(data)[1], '  Sprint 4 · Customers ██████░░░░ 9/15    Slot free    Queue Worker-1, Worker-3    Subagents 5 running    RAM —')
  data.status.queue = []
  assert.ok(linesOf(data)[1].includes('    Queue —    '))
})

test('status file texts: missing and unreadable take the place of Slot and Queue only; stale goes before Sprint', () => {
  const missing = mockupData()
  missing.status = { kind: 'missing' }
  assert.equal(linesOf(missing)[1], '  Sprint 4 · Customers ██████░░░░ 9/15    No status file yet.    Subagents 5 running    RAM 3.4 GB free')
  missing.sprint = { kind: 'missing' }
  assert.equal(linesOf(missing)[1], '  No sprint file yet.    No status file yet.    Subagents 5 running    RAM 3.4 GB free')

  const unreadable = mockupData()
  unreadable.status = { kind: 'unreadable' }
  assert.equal(linesOf(unreadable)[1], "  Sprint 4 · Customers ██████░░░░ 9/15    The status file can't be read.    Subagents 5 running    RAM 3.4 GB free")
  assert.ok(linesOf(unreadable, { color: true })[1].includes(`${YELLOW}The status file can't be read.${RESET}`))

  const stale = mockupData()
  stale.status.updatedAt = NOW - 42 * MINUTE
  assert.equal(
    linesOf(stale)[1],
    '  ⚠ Status is from 42 min ago · Sprint 4 · Customers ██████░░░░ 9/15    Slot Worker-2 · dashboard db tests    Queue Worker-1    Subagents 5 running    RAM 3.4 GB free',
  )
  assert.ok(linesOf(stale, { color: true })[1].includes(`${YELLOW}⚠ Status is from 42 min ago ·${RESET}`))
})

test('times: now under a minute, then whole minutes under 90 min, hours under 36 h, then days', () => {
  const seenAfter = ms => {
    const data = mockupData()
    laneNamed(data, 'Orchestrator').lastSeen = NOW - ms
    return seenOf(linesOf(data), 'Orchestrator')
  }

  const cases = [
    [0, 'now'],
    [12 * SECOND, 'now'],
    [MINUTE - 1, 'now'],
    [MINUTE, '1 min'],
    [89 * SECOND, '1 min'],
    [2 * MINUTE - 1, '1 min'],
    [2 * MINUTE, '2 min'],
    [9 * MINUTE, '9 min'],
    [90 * MINUTE - 1, '89 min'],
    [90 * MINUTE, '1 h'],
    [2 * HOUR, '2 h'],
    [36 * HOUR - 1, '35 h'],
    [36 * HOUR, '1 d'],
    [9 * DAY, '9 d'],
  ]
  for (const [ms, shown] of cases) assert.equal(seenAfter(ms), shown, `${ms} ms`)
})

test('a card shows the dot, name and state; the task; the now step; branch, PR, ctx and seen; the dashed line; one line per subagent', () => {
  const lines = linesOf(mockupData())

  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7].map(offset => cardLine(lines, 'Worker-1', offset)),
    [
      `│ ● Worker-1${sp(25)}busy │`,
      `│ P7 Login · slices B and C${sp(15)}│`,
      `│ now make checks${sp(25)}│`,
      `│ feat/login  #69 draft${sp(6)}ctx 41%  now │`,
      DASHES,
      '│ ↳ builder Opus Login · slice B ·… 4 min │',
      '│ ↳ builder Opus Login · slice C ·… 2 min │',
    ],
  )
  assert.equal(cardLine(lines, 'Worker-3', 3), `│ now done${sp(32)}│`)
  assert.equal(cardLine(lines, 'Worker-3', 6), `│ no subagents${sp(28)}│`)
})

test('a subagent line keeps its time on the right when what is short, and no subagents is dim', () => {
  const data = mockupData()
  laneNamed(data, 'Adviser').subagents[0].what = 'plan.md'

  assert.equal(cardLine(linesOf(data), 'Adviser', 6), `│ ↳ plan-builder Opus plan.md${sp(7)}6 min │`)
  assert.ok(linesOf(data, { color: true }).some(line => line.includes(`${DIM}no subagents${RESET}`)))
  assert.ok(linesOf(data, { color: true }).some(line => line.includes(`${PINK}plan-builder${RESET}`)))
})

test('model ids show their family word', () => {
  const cases = [
    [modelId('opus'), 'Opus'],
    [modelId('sonnet'), 'Sonnet'],
    [modelId('haiku'), 'Haiku'],
    ['gpt-5', 'gpt-5'],
    [null, '—'],
  ]
  for (const [id, shown] of cases) {
    const data = mockupData()
    laneNamed(data, 'Orchestrator').subagents = [subagent('Explore', id, 'x', NOW - 5 * MINUTE)]
    const head = `│ ↳ Explore ${shown} x`
    assert.equal(cardLine(linesOf(data), 'Orchestrator', 6), `${head}${sp(43 - head.length - 7)}5 min │`)
  }
})

test('cards for the states the mockup has no sample for: waiting, silent, offline, and an empty task', () => {
  const data = mockupData()
  for (const each of data.lanes) each.subagents = []
  laneNamed(data, 'Orchestrator').task = ''
  laneNamed(data, 'Worker-1').view = 'waiting'
  laneNamed(data, 'Worker-2').view = 'silent'
  Object.assign(laneNamed(data, 'Worker-3'), { view: 'offline', task: 'old task', now: 'session ended', ctx: null, lastSeen: null })
  const lines = linesOf(data)
  const colored = linesOf(data, { color: true })

  assert.equal(cardLine(lines, 'Orchestrator', 2), `│ no task yet${sp(29)}│`)
  assert.equal(cardLine(lines, 'Worker-1', 1), `│ ⚠ Worker-1${sp(22)}waiting │`)
  assert.equal(cardLine(lines, 'Worker-2', 1), `│ ⚠ Worker-2${sp(23)}silent │`)
  assert.equal(cardLine(lines, 'Worker-3', 1), `│ · Worker-3${sp(22)}offline │`)
  assert.equal(cardLine(lines, 'Worker-3', 2), `│ not running${sp(29)}│`)
  assert.equal(cardLine(lines, 'Worker-3', 3), `│ now —${sp(35)}│`)
  assert.equal(cardLine(lines, 'Worker-3', 4), `│ —  —${sp(27)}ctx —  — │`)
  assert.ok(colored.some(line => line.includes(`${YELLOW}⚠${RESET}`)))
  assert.ok(colored.some(line => line.includes(`${RED}⚠${RESET}`)))
  assert.ok(colored.some(line => line.includes(`${DIM}·${RESET}`)))
})

test('cards are 43 wide at 200 columns and 36 at 180', () => {
  const top36 = `╭${'─'.repeat(34)}╮`
  const data = withNoRuns(mockupData())

  assert.ok(linesOf(data)[4].startsWith(`  ${TOP}  ${TOP}  ${TOP}   `))
  assert.equal(draw(data, { columns: 180 }).layout, 1)
  assert.ok(linesOf(data, { columns: 180 })[4].startsWith(`  ${top36}  ${top36}  ${top36} `))
})

test("a card's top edge names its run: running · what while it holds the slot, waiting for a turn · what while it waits", () => {
  const lines = linesOf(mockupData())
  const colored = linesOf(mockupData(), { color: true })

  assert.equal(cardLine(lines, 'Worker-2', 0), WORKER_2_TOP)
  assert.equal(cardLine(lines, 'Worker-1', 0), WORKER_1_TOP)
  for (const name of ['Orchestrator', 'Adviser', 'Worker-3', 'Reviewer']) assert.equal(cardLine(lines, name, 0), TOP)
  assert.ok(colored.some(line => line.includes(`${YELLOW}running · dashboard db tests${RESET}`)))
  assert.ok(colored.some(line => line.includes(`${MUTED}waiting for a turn · #69 merge run${RESET}`)))
  assert.equal(needOf(mockupData()), needOf(withNoRuns(mockupData())))
})

test('two runs at once: a holder of "Worker-2 + Worker-3" gives each lane its own run, the whats paired in order by " + "', () => {
  const data = mockupData()
  data.status.slot = { holder: 'Worker-2 + Worker-3', what: 'S6 make checks + S7 suite' }
  data.status.queue = [{ holder: 'Worker-1 + Reviewer', what: 'one shared run' }, { holder: 'worker-2', what: 'a later run' }]
  const lines = linesOf(data)

  assert.equal(cardLine(lines, 'Worker-2', 0), topWith('running · S6 make checks'))
  assert.equal(cardLine(lines, 'Worker-3', 0), topWith('running · S7 suite'))
  assert.equal(cardLine(lines, 'Worker-1', 0), topWith('waiting for a turn · one shared run'))
  assert.equal(cardLine(lines, 'Reviewer', 0), topWith('waiting for a turn · one shared run'))
})

test('a run too long for the edge ends with …, the card stays 43 wide, and a run with no what reads running alone', () => {
  const data = mockupData()
  data.status.slot = { holder: 'Worker-2', what: 'the whole dashboard database suite in the slot' }
  data.status.queue = [{ holder: 'Worker-1', what: '' }]
  const lines = linesOf(data)

  assert.equal(cardLine(lines, 'Worker-2', 0), `╭─ ${'running · the whole dashboard database suite in the slot'.slice(0, 36)}… ─╮`)
  assert.equal(cardLine(lines, 'Worker-2', 0).length, 43)
  assert.equal(cardLine(lines, 'Worker-1', 0), topWith('waiting for a turn'))
})

test('with no slot and no queue, or a status file missing or unreadable, every card and row draws as before', () => {
  const quiet = withNoRuns(mockupData())
  const before = linesOf(quiet)
  for (const status of [{ kind: 'missing' }, { kind: 'unreadable' }]) {
    const data = { ...quiet, status }
    const lines = linesOf(data)
    for (const name of LANE_ORDER) assert.equal(cardLine(lines, name, 0), TOP)
    assert.deepEqual(lines.slice(3, 22).map(leftOf), before.slice(3, 22).map(leftOf))
    assert.ok(!linesOf(data, { columns: 170 }).some(line => RUN_LINE.test(line)))
  }
  for (const name of LANE_ORDER) assert.equal(cardLine(before, name, 0), TOP)
  assert.ok(!linesOf(quiet, { columns: 170 }).some(line => RUN_LINE.test(line)))
})

test('a card PR reads #69 before GitHub is read; once read #69 draft, #69, or — when none or no longer open', () => {
  const unread = mockupData()
  unread.github = null
  assert.equal(prLabelOf(linesOf(unread), 'Worker-1'), '#69')
  assert.equal(prLabelOf(linesOf(unread), 'Orchestrator'), '—')

  const read = mockupData()
  assert.equal(prLabelOf(linesOf(read), 'Worker-1'), '#69 draft')
  assert.equal(prLabelOf(linesOf(read), 'Reviewer'), '#69 draft')
  assert.equal(prLabelOf(linesOf(read), 'Worker-3'), '—')

  read.github.open[0].isDraft = false
  assert.equal(prLabelOf(linesOf(read), 'Worker-1'), '#69')

  Object.assign(laneNamed(read, 'Worker-2'), { branch: 'feat/old', pr: 61 })
  assert.equal(prLabelOf(linesOf(read), 'Worker-2'), '—')
})

test('SESSIONS title counts each state above 0, then the subagents', () => {
  assert.equal(leftOf(linesOf(mockupData())[3]), '  SESSIONS  5 busy · 1 idle · 5 subagents')

  const data = mockupData()
  for (const each of data.lanes) each.subagents = []
  laneNamed(data, 'Adviser').view = 'idle'
  laneNamed(data, 'Adviser').subagents = [subagent('Explore', null, 'x', NOW)]
  laneNamed(data, 'Worker-1').view = 'waiting'
  laneNamed(data, 'Worker-2').view = 'silent'
  laneNamed(data, 'Worker-3').view = 'offline'
  laneNamed(data, 'Reviewer').view = 'offline'

  assert.equal(leftOf(linesOf(data)[3]), '  SESSIONS  1 busy · 1 idle · 1 waiting · 1 silent · 2 offline · 1 subagent')
})

test('SPRINT title: the sprint file\'s name in capitals and the derived counts; the name alone without pieces; SPRINT without the file', () => {
  assert.equal(linesOf(mockupData())[3].slice(138), 'SPRINT 4 · CUSTOMERS  9 done · 2 building · 4 to go')
  assert.ok(linesOf(mockupData(), { color: true })[3].includes(`${GRAY}${BOLD}SPRINT 4 · CUSTOMERS${RESET}`))

  const data = mockupData()
  data.sprint = { ...data.sprint, pieces: [] }
  assert.equal(linesOf(data)[3].slice(138), 'SPRINT 4 · CUSTOMERS')
  data.sprint = { kind: 'missing' }
  assert.equal(linesOf(data)[3].slice(138), 'SPRINT')
})

test('SPRINT box: a notice in place of the pieces when the sprint file is missing, has none, or is unreadable', () => {
  const missing = mockupData()
  missing.sprint = { kind: 'missing' }
  assert.equal(linesOf(missing)[7].slice(138), `│ No pieces in the sprint file yet.${sp(24)}│`)
  assert.ok(linesOf(missing, { color: true })[7].includes(`${GRAY}No pieces in the sprint file yet.`))

  const none = mockupData()
  none.sprint = { ...none.sprint, pieces: [] }
  assert.equal(linesOf(none)[7].slice(138), `│ No pieces in the sprint file yet.${sp(24)}│`)

  const unreadable = mockupData()
  unreadable.sprint = { kind: 'unreadable' }
  assert.equal(linesOf(unreadable)[7].slice(138), `│ The sprint file can't be read.${sp(27)}│`)
  assert.ok(linesOf(unreadable, { color: true })[7].includes(`${YELLOW}The sprint file can't be read.`))
})

test('SPRINT box: a yellow last row says how many pieces could not be read', () => {
  const one = mockupData()
  one.sprint = { ...one.sprint, skipped: 1 }
  const lines = linesOf(one, { rows: 60 })
  assert.equal(lines[22].slice(138), `│ 1 piece can't be read.${sp(35)}│`)
  assert.equal(lines[23].slice(138), `╰${'─'.repeat(58)}╯`)
  assert.ok(linesOf(one, { rows: 60, color: true })[22].includes(`${YELLOW}1 piece can't be read.`))

  const two = mockupData()
  two.sprint = { ...two.sprint, pieces: [], skipped: 2 }
  assert.equal(linesOf(two)[7].slice(138), `│ No pieces in the sprint file yet.${sp(24)}│`)
  assert.equal(linesOf(two)[8].slice(138), `│ 2 pieces can't be read.${sp(34)}│`)
})

test('SPRINT box: each row derives from the lanes and GitHub; a review row is drawn in building\'s style', () => {
  const data = mockupData()
  const rowOf = name => linesOf(data).find(line => line.slice(138).includes(` ${name} `)).slice(138)

  assert.equal(rowOf('Login'), `│ ◐  Login${sp(18)}in review #69${sp(13)}w4   │`)
  assert.ok(linesOf(data, { color: true }).some(line => line.includes(`${YELLOW}◐${RESET}`) && line.includes(`${WHITE}Login`) && line.includes(`${YELLOW}in review #69`)))

  data.github.open = data.github.open.filter(pr => pr.number !== 69)
  assert.equal(rowOf('Login'), `│ ◐  Login${sp(18)}Worker-1 · building${sp(7)}w4   │`)

  laneNamed(data, 'Worker-1').branch = ''
  assert.equal(rowOf('Login'), `│ ○  Login${sp(18)}waiting${sp(19)}w4   │`)

  data.github = null
  assert.equal(rowOf('Login'), `│ ○  Login${sp(18)}checking GitHub${sp(11)}w4   │`)
  assert.equal(rowOf('Design sample'), `│ ✓  Design sample${sp(10)}published${sp(17)}w1   │`)
})

test('OPEN PRS rows: repo without its owner, PR, title, By, draft or ready, CI and age', () => {
  const lines = linesOf(mockupData())

  assert.deepEqual(
    [69, 70, 54, 18, 27].map(number => prColumnsOf(prRowOf(lines, number))),
    [
      { repo: 'web', number: '#69', title: 'feat: Login, as in the design v2', by: 'Worker-1', state: 'draft', ci: '◌ running · 2 min', age: '25 min' },
      { repo: 'web', number: '#70', title: 'feat: Dashboard, five charts and a list', by: 'Worker-2', state: 'draft', ci: '✗ failed · test', age: '40 min' },
      { repo: 'api', number: '#54', title: 'chore(deps): bump nodemailer to 10.6.0', by: 'Dependabot', state: 'ready', ci: '✓ passed · 5 billed min', age: '2 h' },
      { repo: 'web', number: '#18', title: 'chore(main): release 0.2.0', by: 'release', state: 'ready', ci: '⏸ waits for approval', age: '9 d' },
      { repo: 'api', number: '#27', title: 'chore: release main', by: 'release', state: 'ready', ci: '⏸ waits for approval', age: '9 d' },
    ],
  )
})

test('CI: the four mockup wordings plus no CI, each in its colour', () => {
  const data = mockupData()
  data.github.open.push(openPr(API, 71, 'feat: Nothing ran'))
  const lines = linesOf(data)
  const colored = linesOf(data, { color: true })

  assert.equal(prColumnsOf(prRowOf(lines, 71)).ci, 'no CI')
  assert.ok(colored.some(line => line.includes(`${YELLOW}◌ running · 2 min`)))
  assert.ok(colored.some(line => line.includes(`${RED}✗ failed · test`)))
  assert.ok(colored.some(line => line.includes(`${GREEN}✓ passed · 5 billed min${RESET}`)))
  assert.ok(colored.some(line => line.includes(`${GRAY}⏸ waits for approval`)))
  assert.ok(colored.some(line => line.includes(`${GRAY}no CI`)))
})

test('By: the lane on the PR branch in the lanes\' order, then a worker whose PR it is, then Dependabot, release or —', () => {
  const data = mockupData()
  laneNamed(data, 'Adviser').branch = 'feat/login'
  Object.assign(laneNamed(data, 'Worker-3'), { pr: 54, prRepo: API })
  Object.assign(laneNamed(data, 'Reviewer'), { pr: 18, prRepo: WEB })
  data.github.open.push(openPr(WEB, 71, 'fix: Something', { branch: 'fix/something' }))
  const lines = linesOf(data)
  const byOf = number => prColumnsOf(prRowOf(lines, number)).by

  assert.equal(byOf(69), 'Adviser')
  assert.equal(byOf(70), 'Worker-2')
  assert.equal(byOf(54), 'Worker-3')
  assert.equal(byOf(18), 'release')
  assert.equal(byOf(27), 'release')
  assert.equal(byOf(71), '—')
})

test('OPEN PRS: the title alone and GitHub not read yet. before the first read; No open PRs. with none; counts above 0 only', () => {
  const unread = mockupData()
  unread.github = null
  const unreadLines = linesOf(unread)
  const unreadTop = openPrsTop(unreadLines)
  assert.equal(leftOf(unreadLines[unreadTop]), '  OPEN PRS')
  assert.equal(leftOf(unreadLines[unreadTop + 3]), '  GitHub not read yet.')

  const empty = mockupData()
  empty.github.open = []
  const emptyLines = linesOf(empty)
  const emptyTop = openPrsTop(emptyLines)
  assert.equal(leftOf(emptyLines[emptyTop]), '  OPEN PRS  0 open')
  assert.equal(leftOf(emptyLines[emptyTop + 3]), '  No open PRs.')

  const one = mockupData()
  one.github.open = one.github.open.slice(3, 4)
  const oneLines = linesOf(one)
  assert.equal(leftOf(oneLines[openPrsTop(oneLines)]), '  OPEN PRS  1 open')
})

test('RECENT: merges, CI results, subagent starts and notes, each in its colour', () => {
  const data = mockupData()
  for (const each of data.lanes) each.subagents = []
  laneNamed(data, 'Adviser').subagents = [subagent('plan-builder', modelId('opus'), 'account-reset.md', utcTime(13, 4))]
  const colored = linesOf(data, { color: true })
  const has = text => colored.some(line => line.includes(text))

  assert.equal(linesOf(data)[openPrsTop(linesOf(data))].slice(138), 'RECENT')
  assert.ok(has(`${GREEN}merged #64 Settings${RESET}`))
  assert.ok(has(`${GREEN}web deployed after main CI${RESET}`))
  assert.ok(has(`${RED}#70 Dashboard failed · test${RESET}`))
  assert.ok(has(`${YELLOW}asked for the slot${RESET}`))
  assert.ok(has(`${PINK}started a plan-builder${RESET}`))
  assert.ok(has(`${TEXT}handed Dashboard to Worker-2${RESET}`))
  assert.ok(has(`${WHITE}Reviewer  ${RESET}`))
})

test("recent keeps today's local events only", () => {
  const data = quietData()
  data.notes = [
    { at: MIDNIGHT - MINUTE, who: 'Adviser', what: 'yesterday', color: null },
    { at: MIDNIGHT, who: 'Adviser', what: 'today', color: null },
  ]
  assert.deepEqual(recentColumn(linesOf(data)), ['00:00  Adviser     today'])

  data.notes = Array.from({ length: 8 }, (_, index) => ({ at: utcTime(9, index), who: 'Worker-1', what: `note ${index}`, color: null }))
  assert.deepEqual(recentColumn(linesOf(data)), [
    '09:07  Worker-1    note 7',
    '09:06  Worker-1    note 6',
    '09:05  Worker-1    note 5',
    '09:04  Worker-1    note 4',
    '09:03  Worker-1    note 3',
    '09:02  Worker-1    note 2',
  ])

  const before = process.env.TZ
  process.env.TZ = 'America/New_York'
  try {
    data.notes = [{ at: MIDNIGHT + HOUR, who: 'Adviser', what: 'late', color: null }]
    assert.deepEqual(recentColumn(linesOf(data)), ['Nothing yet.'])
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
})

test('RECENT short title drops the conventional prefix and stops at the first comma; unfinished CI adds no line', () => {
  const data = quietData()
  data.github = {
    checkedAt: NOW,
    open: [
      openPr(API, 54, 'chore(deps): bump nodemailer to 10.6.0', { ci: { kind: 'passed', billedMinutes: 5, finishedAt: utcTime(12, 0) } }),
      openPr(API, 55, 'fix: Still running, checks', { ci: { kind: 'failed', job: 'lint', finishedAt: null } }),
    ],
    merged: [
      { repo: WEB, number: 12, title: 'fix(read): Lane view, offline rule', mergedAt: utcTime(13, 0) },
      { repo: API, number: 30, title: 'feat!: Breaking, change', mergedAt: utcTime(11, 0) },
    ],
  }

  assert.deepEqual(recentColumn(linesOf(data)), [
    '13:00  Reviewer    merged #12 Lane view',
    '12:00  CI          #54 bump nodemailer to 10.6.0 passed',
    '11:00  Reviewer    merged #30 Breaking',
  ])
})

test('RECENT shows Nothing yet. with no lines', () => {
  assert.deepEqual(recentColumn(linesOf(quietData())), ['Nothing yet.'])
})

test('rows variant: a header row and a rule, one row per lane, each subagent under it from the State column', () => {
  const lines = linesOf(mockupData(), { columns: 170 })
  const left = line => line.slice(0, 105).trimEnd()
  const header = lines.findIndex(line => line.startsWith('  Session'))
  const worker1 = lines.findIndex(line => line.startsWith('  ● Worker-1'))
  const worker3 = lines.findIndex(line => line.startsWith('  ○ Worker-3'))

  assert.equal(left(lines[header]), `  Session${sp(8)}State${sp(3)}Task${sp(24)}Now${sp(14)}Branch${sp(7)}PR${sp(9)}Ctx${sp(2)}Seen`)
  assert.equal(left(lines[header + 1]), `  ${'─'.repeat(103)}`)
  const worker2 = lines.findIndex(line => line.startsWith('  ● Worker-2'))

  assert.equal(left(lines[worker1]), `  ● Worker-1${sp(5)}busy${sp(4)}P7 Login · slices B and C${sp(3)}make checks${sp(6)}feat/login${sp(3)}#69 draft${sp(2)}41%${sp(2)}now`)
  assert.equal(left(lines[worker1 + 1]), `${sp(17)}waiting for a turn · #69 merge run`)
  assert.equal(left(lines[worker1 + 2]), `${sp(17)}↳ builder Opus Login · slice B · login form 4 min`)
  assert.equal(left(lines[worker1 + 3]), `${sp(17)}↳ builder Opus Login · slice C · login state 2 min`)
  assert.equal(left(lines[worker2 + 1]), `${sp(17)}running · dashboard db tests`)
  assert.ok(lines[worker3 + 1].startsWith('  ● Reviewer'))
  assert.ok(!lines.some(line => line.includes('no subagents')))
})

const rowsOf = data => linesOf(withNoRuns(data), { columns: 170 })
const hasLine = (lines, text) => lines.some(line => line.includes(text))
const leftColumnOf = line => line.slice(0, 105).trimEnd()

test('a pr-reviewer line names the PR it reviews by number and short title, from the repo its what names when two share the number', () => {
  const data = mockupData()
  data.github.open.push(openPr(API, 69, 'fix: Contact form, without email'))
  laneNamed(data, 'Reviewer').subagents = [
    subagent('pr-reviewer', modelId('opus'), 'Review api PR #69', NOW - 5 * MINUTE),
    subagent('pr-reviewer', modelId('opus'), 'Review web PR #70', NOW - 3 * MINUTE),
  ]
  const lines = rowsOf(data)

  assert.ok(hasLine(lines, '↳ pr-reviewer Opus #69 (Contact form) 5 min'))
  assert.ok(hasLine(lines, '↳ pr-reviewer Opus #70 (Dashboard) 3 min'))
})

test("a builder line puts its piece first: its lane PR's short title, else its branch in words", () => {
  const data = mockupData()
  Object.assign(laneNamed(data, 'Worker-2'), {
    branch: 'feat/search-box',
    pr: null,
    prRepo: null,
    subagents: [subagent('builder', modelId('opus'), 'Slice B: the client', NOW - 3 * MINUTE)],
  })
  const lines = rowsOf(data)

  assert.ok(hasLine(lines, '↳ builder Opus Login · slice B · login form 4 min'))
  assert.ok(hasLine(lines, '↳ builder Opus Search box · Slice B: the client 3 min'))
})

test('when nothing matches, a subagent line shows its what as before', () => {
  const data = mockupData()
  data.github.open.push(openPr(API, 70, 'feat: Login page'))
  laneNamed(data, 'Reviewer').subagents = [
    subagent('pr-reviewer', modelId('opus'), 'Review PR #404', NOW - 5 * MINUTE),
    subagent('pr-reviewer', modelId('opus'), 'Review PR #70', NOW - 4 * MINUTE),
    subagent('pr-reviewer', modelId('opus'), 'Review the diff', NOW - 3 * MINUTE),
  ]
  laneNamed(data, 'Worker-3').subagents = [subagent('builder', modelId('opus'), 'slice A · domain', NOW - 2 * MINUTE)]
  const lines = rowsOf(data)

  assert.ok(hasLine(lines, '↳ pr-reviewer Opus Review PR #404 5 min'))
  assert.ok(hasLine(lines, '↳ pr-reviewer Opus Review PR #70 4 min'))
  assert.ok(hasLine(lines, '↳ pr-reviewer Opus Review the diff 3 min'))
  assert.ok(hasLine(lines, '↳ builder Opus slice A · domain 2 min'))
  assert.ok(hasLine(lines, '↳ Explore Sonnet callers of createdDate 1 min'))
  assert.ok(hasLine(lines, '↳ plan-builder Opus account-reset.md 6 min'))
})

test('RECENT says what a pr-reviewer or a builder started on, and the type alone when nothing matches', () => {
  const data = mockupData()
  data.notes = []
  data.github.merged = []
  for (const pr of data.github.open) pr.ci = { kind: 'none' }
  for (const each of data.lanes) each.subagents = []
  laneNamed(data, 'Reviewer').subagents = [
    subagent('pr-reviewer', modelId('opus'), 'Review web PR #69', utcTime(13, 5)),
    subagent('pr-reviewer', modelId('opus'), 'Review PR #404', utcTime(13, 3)),
  ]
  laneNamed(data, 'Worker-1').subagents = [subagent('builder', modelId('opus'), 'slice B', utcTime(13, 4))]
  laneNamed(data, 'Adviser').subagents = [subagent('plan-builder', modelId('opus'), 'account-reset.md', utcTime(13, 2))]

  assert.deepEqual(recentColumn(linesOf(data)), [
    '13:05  Reviewer    started a pr-reviewer · #69 (Login)',
    '13:04  Worker-1    started a builder · Login · slice B',
    '13:03  Reviewer    started a pr-reviewer',
    '13:02  Adviser     started a plan-builder',
  ])
})

test('when the lines above are cut, the rule and the footer text keep the last two rows', () => {
  const five = linesOf(mockupData(), { rows: 5 })
  assert.ok(five[2].endsWith('…'))
  assert.deepEqual(five.slice(3), FOOTER)

  assert.deepEqual(linesOf(mockupData(), { rows: 2 }), FOOTER)
  assert.deepEqual(linesOf(mockupData(), { rows: 1 }), FOOTER.slice(1))
})

test('a long factory folder is cut and Ctrl+C to quit stays', () => {
  const data = mockupData()
  data.factoryDir = `~/${'f'.repeat(298)}`
  const lines = linesOf(data)

  assert.equal(lines.at(-1).length, 198)
  assert.ok(lines.at(-1).includes('…'))
  assert.ok(lines.at(-1).endsWith('Ctrl+C to quit'))
})

const frameAt = (data, now) => screenOf(data, now, { columns: 200, rows: 51, color: false }).lines.join('\n')

function timelessData() {
  const data = quietData()
  for (const each of data.lanes) each.lastSeen = null
  return data
}

test('the screen stays the same until the next moment a drawn time changes, and changes at it', () => {
  const data = mockupData()
  let now = NOW

  for (let step = 0; step < 250; step++) {
    const next = nextChangeOf(data, now)
    assert.ok(next > now, `step ${step}`)
    assert.equal(frameAt(data, next - 1), frameAt(data, now), `the same until ${new Date(next).toISOString()}`)
    assert.notEqual(frameAt(data, next), frameAt(data, next - 1), `a change at ${new Date(next).toISOString()}`)
    now = next
  }

  assert.ok(now > NOW + 30 * MINUTE)
})

test('an age reads now under a minute, then steps each minute to 89 min, each hour to 35 h, then each day', () => {
  const data = timelessData()
  const nextFor = age => {
    laneNamed(data, 'Worker-2').lastSeen = NOW - age
    return nextChangeOf(data, NOW) - NOW
  }

  assert.equal(nextFor(5 * SECOND), 55 * SECOND)
  assert.equal(nextFor(42.5 * SECOND), 17.5 * SECOND)
  assert.equal(nextFor(89 * SECOND + 600), 30 * SECOND + 400)
  assert.equal(nextFor(14 * MINUTE + 32 * SECOND), 28 * SECOND)
  assert.equal(nextFor(3 * HOUR - 20 * SECOND), 20 * SECOND)
  assert.equal(nextFor(36 * HOUR - 30 * SECOND), 30 * SECOND)
  assert.equal(nextFor(4 * DAY - 10 * SECOND), 10 * SECOND)
  assert.equal(nextFor(2 * HOUR + 30 * MINUTE), 58 * SECOND)
})

test('ages under a minute read now, so the next change is a minute away, not a second', () => {
  const minute = NOW - 2 * SECOND
  const data = timelessData()
  for (const name of ['Worker-1', 'Worker-2', 'Worker-3']) laneNamed(data, name).lastSeen = minute

  assert.equal(nextChangeOf(data, minute) - minute, MINUTE)
  for (const at of [minute + SECOND, minute + 10 * SECOND, minute + MINUTE - 1]) {
    assert.equal(nextChangeOf(data, at), minute + MINUTE)
    assert.equal(frameAt(data, at), frameAt(data, minute))
  }
})

test('with no age on screen the next change is the next minute', () => {
  assert.equal(nextChangeOf(timelessData(), NOW), NOW - 2 * SECOND + MINUTE)
  assert.equal(nextChangeOf(timelessData(), MIDNIGHT - 30 * SECOND), MIDNIGHT)
})

test('the status turning stale is a moment: the warning shows 1 ms after 30 minutes', () => {
  const data = timelessData()
  data.status = { ...data.status, updatedAt: NOW - STATUS_STALE_MS + 20 * SECOND }

  const next = nextChangeOf(data, NOW)

  assert.equal(next, data.status.updatedAt + STATUS_STALE_MS + 1)
  assert.doesNotMatch(frameAt(data, next - 1), /Status is from/)
  assert.match(frameAt(data, next), /⚠ Status is from 30 min ago/)
})

test('PR ages, a running CI and subagent times are moments too', () => {
  const at = fields => {
    const data = timelessData()
    data.github = { checkedAt: NOW, open: [openPr(WEB, 69, 'feat: Login', fields)], merged: [] }
    return nextChangeOf(data, NOW) - NOW
  }
  const subagentAt = startedAt => {
    const data = timelessData()
    laneNamed(data, 'Worker-1').subagents = [subagent('builder', modelId('sonnet'), 'slice B', startedAt)]
    return nextChangeOf(data, NOW) - NOW
  }

  assert.equal(at({ createdAt: NOW - 25 * MINUTE - 50 * SECOND }), 10 * SECOND)
  assert.equal(at({ createdAt: NOW - DAY, ci: { kind: 'running', since: NOW - 3 * SECOND } }), 57 * SECOND)
  assert.equal(subagentAt(NOW - 70 * SECOND), 50 * SECOND)
})

const backgroundOf = (kind, what, startedAt = NOW - 4 * MINUTE) => ({ id: kind, kind, what, startedAt })
const MONITOR_CARD_LINE = `│ ↳ ● monitor npm run dev${sp(11)}4 min │`
const SHELL_CARD_LINE = `│ ↳ ● shell tail the log${sp(12)}4 min │`
const WORKFLOW_CARD_LINE = `│ ↳ ● workflow CI run 4411${sp(10)}4 min │`

test('a monitor is a child line in its lane card, after the subagents, with a blue dot and no model', () => {
  const data = mockupData()
  laneNamed(data, 'Worker-1').background = [backgroundOf('monitor', 'npm run dev')]
  const lines = linesOf(data)
  const colored = linesOf(data, { color: true })

  assert.equal(cardLine(lines, 'Worker-1', 6), '│ ↳ builder Opus Login · slice B ·… 4 min │')
  assert.equal(cardLine(lines, 'Worker-1', 7), '│ ↳ builder Opus Login · slice C ·… 2 min │')
  assert.equal(cardLine(lines, 'Worker-1', 8), MONITOR_CARD_LINE)
  assert.equal(cardLine(lines, 'Worker-1', 9), BOTTOM)
  assert.ok(colored.some(line => line.includes(`${BLUE}●${RESET} ${BLUE}monitor${RESET} ${TEXT}npm run dev`)))
})

test('a shell and a workflow are child lines too, each with the blue dot and its kind, in the cards and the lane table', () => {
  const data = mockupData()
  laneNamed(data, 'Worker-1').background = [backgroundOf('shell', 'tail the log'), backgroundOf('workflow', 'CI run 4411')]
  const lines = linesOf(data)
  const colored = linesOf(data, { color: true })

  assert.equal(cardLine(lines, 'Worker-1', 8), SHELL_CARD_LINE)
  assert.equal(cardLine(lines, 'Worker-1', 9), WORKFLOW_CARD_LINE)
  assert.equal(cardLine(lines, 'Worker-1', 10), BOTTOM)
  assert.ok(colored.some(line => line.includes(`${BLUE}●${RESET} ${BLUE}shell${RESET} ${TEXT}tail the log`)))
  assert.ok(colored.some(line => line.includes(`${BLUE}●${RESET} ${BLUE}workflow${RESET} ${TEXT}CI run 4411`)))

  const rows = rowsOf(data)
  const worker1 = rows.findIndex(line => line.startsWith('  ● Worker-1'))
  assert.equal(leftColumnOf(rows[worker1 + 3]), `${sp(17)}↳ ● shell tail the log 4 min`)
  assert.equal(leftColumnOf(rows[worker1 + 4]), `${sp(17)}↳ ● workflow CI run 4411 4 min`)
})

test('a card has a row for each background item too, so the cards beside it keep their height', () => {
  const data = mockupData()
  laneNamed(data, 'Worker-1').background = [backgroundOf('monitor', 'npm run dev')]
  const lines = linesOf(data)

  assert.equal(cardLine(lines, 'Orchestrator', 8), BLANK)
  assert.equal(cardLine(lines, 'Orchestrator', 9), BOTTOM)
  assert.equal(cardLine(lines, 'Adviser', 9), BOTTOM)
})

test('a lane with only a background item has no "no subagents" line, and a running lane with a monitor reads monitoring', () => {
  const data = quietData()
  laneNamed(data, 'Worker-1').background = [backgroundOf('monitor', 'npm run dev')]
  const worker3 = laneNamed(data, 'Worker-3')
  worker3.view = 'running'
  worker3.background = [backgroundOf('monitor', 'tail the log')]
  const lines = linesOf(data)

  assert.equal(cardLine(lines, 'Worker-1', 6), MONITOR_CARD_LINE)
  assert.equal(cardLine(lines, 'Worker-1', 7), BOTTOM)
  assert.equal(cardLine(lines, 'Worker-3', 3), `│ now monitoring${sp(26)}│`)
  assert.equal(cardLine(lines, 'Worker-3', 6), `│ ↳ ● monitor tail the log${sp(10)}4 min │`)
  assert.equal(cardLine(lines, 'Worker-3', 7), BOTTOM)
})

test('the lane table draws each background item after the subagent lines, and a running lane with a monitor reads monitoring', () => {
  const data = mockupData()
  laneNamed(data, 'Worker-1').background = [backgroundOf('monitor', 'npm run dev')]
  const worker3 = laneNamed(data, 'Worker-3')
  worker3.view = 'running'
  worker3.background = [backgroundOf('monitor', 'tail the log')]
  const lines = rowsOf(data)
  const worker1 = lines.findIndex(line => line.startsWith('  ● Worker-1'))
  const running = lines.findIndex(line => line.startsWith('  ● Worker-3'))

  assert.equal(leftColumnOf(lines[worker1 + 1]), `${sp(17)}↳ builder Opus Login · slice B · login form 4 min`)
  assert.equal(leftColumnOf(lines[worker1 + 2]), `${sp(17)}↳ builder Opus Login · slice C · login state 2 min`)
  assert.equal(leftColumnOf(lines[worker1 + 3]), `${sp(17)}↳ ● monitor npm run dev 4 min`)
  assert.ok(leftColumnOf(lines[running]).includes('running'))
  assert.ok(leftColumnOf(lines[running]).includes('monitoring'))
  assert.equal(leftColumnOf(lines[running + 1]), `${sp(17)}↳ ● monitor tail the log 4 min`)
})

test('a running lane is drawn in blue, with its blue dot and its state word', () => {
  const data = quietData()
  const worker3 = laneNamed(data, 'Worker-3')
  worker3.view = 'running'
  worker3.background = [backgroundOf('shell', 'tail the log')]

  assert.equal(cardLine(linesOf(data), 'Worker-3', 1), `│ ● Worker-3${sp(22)}running │`)
  const colored = linesOf(data, { color: true })
  assert.ok(colored.some(line => line.includes(`${BLUE}●${RESET} `)))
  assert.ok(colored.some(line => line.includes(`${BLUE}running${RESET}`)))
})

test('a running lane reads in background when one of its items is not a monitor', () => {
  const data = quietData()
  const worker3 = laneNamed(data, 'Worker-3')
  worker3.view = 'running'
  worker3.background = [backgroundOf('monitor', 'tail the log'), backgroundOf('shell', 'npm run dev')]
  const lines = linesOf(data)

  assert.equal(cardLine(lines, 'Worker-3', 3), `│ now in background${sp(23)}│`)
  assert.equal(cardLine(lines, 'Worker-3', 6), `│ ↳ ● monitor tail the log${sp(10)}4 min │`)
  assert.equal(cardLine(lines, 'Worker-3', 7), `│ ↳ ● shell npm run dev${sp(13)}4 min │`)
  assert.equal(cardLine(lines, 'Worker-3', 8), BOTTOM)
})

test('a running lane with a subagent and no background reads waiting on subagents as its step', () => {
  const data = quietData()
  const worker3 = laneNamed(data, 'Worker-3')
  worker3.view = 'running'
  worker3.subagents = [subagent('Explore', modelId('sonnet'), 'callers of createdDate', NOW - 2 * MINUTE)]
  const lines = linesOf(data)

  assert.equal(cardLine(lines, 'Worker-3', 1), `│ ● Worker-3${sp(22)}running │`)
  assert.equal(cardLine(lines, 'Worker-3', 3), `│ now waiting on subagents${sp(16)}│`)
})

test('a background item line is cut to its width in the cards and the lane table, as a subagent line is', () => {
  const data = mockupData()
  laneNamed(data, 'Worker-1').background = [backgroundOf('monitor', 'w'.repeat(200))]

  assert.equal(cardLine(linesOf(data), 'Worker-1', 8), `│ ↳ ● monitor ${'w'.repeat(20)}… 4 min │`)
  const lines = rowsOf(data)
  const worker1 = lines.findIndex(line => line.startsWith('  ● Worker-1'))
  assert.equal(leftColumnOf(lines[worker1 + 3]), `${sp(17)}↳ ● monitor ${'w'.repeat(69)}… 4 min`)
})

test('the header and the SESSIONS title count subagents only, not background items', () => {
  const data = mockupData()
  laneNamed(data, 'Worker-1').background = [backgroundOf('monitor', 'npm run dev')]
  const lines = linesOf(data)

  assert.ok(lines[1].includes('Subagents 5 running'))
  assert.equal(leftOf(lines[3]), '  SESSIONS  5 busy · 1 idle · 5 subagents')
})

test('the SESSIONS title counts a running lane as running', () => {
  const data = mockupData()
  const worker3 = laneNamed(data, 'Worker-3')
  worker3.view = 'running'
  worker3.background = [backgroundOf('monitor', 'tail the log')]

  assert.equal(leftOf(linesOf(data)[3]), '  SESSIONS  5 busy · 1 running · 5 subagents')
})

test('a background item age is a moment too: its time changes on the screen when the minute does', () => {
  const data = timelessData()
  laneNamed(data, 'Worker-1').background = [backgroundOf('monitor', 'npm run dev', NOW - 70 * SECOND)]

  assert.equal(nextChangeOf(data, NOW) - NOW, 50 * SECOND)
})
