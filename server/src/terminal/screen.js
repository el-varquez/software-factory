import { STATUS_STALE_MS, isStale } from '../../plugin/software-factory-board/hooks/status.ts'
import { prOf, runningStepOf } from '../../plugin/software-factory-board/hooks/lanes.ts'
import { countsOf, pieceViewsOf } from '../../plugin/software-factory-board/hooks/sprint.ts'

const GREEN = '#16C60C'
const GRAY = '#8A8A8A'
const YELLOW = '#F9F1A5'
const RED = '#E74856'
const BLUE = '#3B78FF'
const CYAN = '#61D6D6'
const PURPLE = '#B4A0FF'
const PINK = '#F2A2E8'
const BRIGHT = '#E6E6E6'
const TEXT = '#CCCCCC'
const MUTED = '#A8A8A8'
const DIM = '#6E6E6E'
const WHITE = '#FFFFFF'
const BUSY_BORDER = '#2E5E2E'
const RULE = '#3A3A3A'
const DASH = '#2E2E2E'
const FOOTER_RULE = '#1E1E1E'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const MARGIN = '  '
const RIGHT_WIDTH = 60
const COLUMN_GAP = 3
const CARDS_MIN_COLUMNS = 180
const CARDS_PER_ROW = 3
const CARD_GAP = '  '
const BRANCH_GAP = '  '
const FACTS_MIN_GAP = 3
const FOOTER_ROWS = 2
const BAR_CELLS = 10
const BAR_PARTIALS = '▏▎▍▌▋▊▉'
const RECENT_LIMIT = 6
const LIVE_TEXT = 'live'
const QUIT_TEXT = 'Ctrl+C to quit'

const LANE_COLUMNS = { session: 14, state: 7, now: 16, branch: 12, pr: 10, ctx: 4, seen: 6 }
const LANE_FIXED_WIDTH = Object.values(LANE_COLUMNS).reduce((sum, width) => sum + width) + 7
const TASK_MIN_WIDTH = 10
const LEFT_MIN_WIDTH = LANE_FIXED_WIDTH + TASK_MIN_WIDTH
const SUBAGENT_INDENT = LANE_COLUMNS.session + 1

const PR_COLUMNS = { repo: 16, number: 4, by: 10, state: 5, ci: 23, age: 6 }
const PR_FIXED_WIDTH = Object.values(PR_COLUMNS).reduce((sum, width) => sum + width) + 12
const TITLE_MIN_WIDTH = 10

const SPRINT_INNER = RIGHT_WIDTH - 4
const STATUS_WIDTH = 24
const WAVE_WIDTH = 4
const PIECE_NAME_WIDTH = SPRINT_INNER - 3 - STATUS_WIDTH - WAVE_WIDTH - 4

const TIME_WIDTH = 5
const WHO_WIDTH = 10
const WHAT_WIDTH = RIGHT_WIDTH - TIME_WIDTH - WHO_WIDTH - 4

const LAYOUTS = [
  { number: 1, cards: true, recent: true },
  { number: 2, cards: true, recent: false },
  { number: 3, cards: false, recent: false },
]

const VIEWS = {
  busy: { dot: '●', color: GREEN, border: BUSY_BORDER },
  running: { dot: '●', color: BLUE, border: RULE },
  idle: { dot: '○', color: GRAY, border: RULE },
  waiting: { dot: '⚠', color: YELLOW, border: RULE },
  silent: { dot: '⚠', color: RED, border: RULE },
  offline: { dot: '·', color: DIM, border: RULE },
}

const BUILDING = { icon: '◐', color: YELLOW, name: WHITE }

const PIECES = {
  done: { icon: '✓', color: GREEN, name: TEXT },
  building: BUILDING,
  review: BUILDING,
  waiting: { icon: '○', color: GRAY, name: MUTED },
}

const NOTE_COLORS = { green: GREEN, yellow: YELLOW, red: RED }

const RUNS = { running: { label: 'running', color: YELLOW }, waiting: { label: 'waiting for a turn', color: MUTED } }
const RUN_JOIN = ' + '

const span = (text, color = null, bold = false) => ({ text, color, bold })
const spaces = count => span(' '.repeat(Math.max(0, count)))
const textOf = line => line.map(({ text }) => text).join('')
const widthOf = line => textOf(line).length

function take(text, units) {
  let kept = ''
  for (const char of text) {
    if (kept.length + char.length > units) break
    kept += char
  }
  return kept
}

const clip = (text, width) => (text.length <= width ? text : width < 1 ? '' : `${take(text, width - 1)}…`)
const fit = (text, width) => clip(text, width).padEnd(width)
const cell = (text, width, color = null, bold = false) => [span(fit(text, width), color, bold)]
const joined = (items, separator) => items.flatMap((item, index) => (index ? [span(separator), ...item] : item))

function takeLine(line, units) {
  const kept = []
  let room = units
  for (const segment of line) {
    if (segment.text.length > room) return [...kept, { ...segment, text: take(segment.text, room) }]
    kept.push(segment)
    room -= segment.text.length
  }
  return kept
}

function withEllipsis(line, width) {
  const kept = takeLine(line, width - 1)
  return [...kept, span('…', kept.at(-1)?.color ?? null)]
}

const clipLine = (line, width) => (widthOf(line) <= width ? line : width < 1 ? [] : withEllipsis(line, width))

function padLine(line, width) {
  const clipped = clipLine(line, width)
  return [...clipped, spaces(width - widthOf(clipped))]
}

const spread = (left, right, width) => [...left, spaces(Math.max(1, width - widthOf(left) - widthOf(right))), ...right]

function trimEnd(line) {
  const kept = [...line]
  while (kept.length && !kept.at(-1).text.trimEnd()) kept.pop()
  if (kept.length) kept[kept.length - 1] = { ...kept.at(-1), text: kept.at(-1).text.trimEnd() }
  return kept
}

function beside(left, right, leftWidth) {
  return Array.from({ length: Math.max(left.length, right.length) }, (_, row) => {
    const start = clipLine(left[row] ?? [], leftWidth)
    return right[row] ? [...start, spaces(leftWidth - widthOf(start) + COLUMN_GAP), ...right[row]] : start
  })
}

const ESC = '\x1b['
const RESET = `${ESC}0m`
const BOLD = `${ESC}1m`
const rgbOf = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)).join(';')

function paint({ text, color, bold }) {
  if (!text || (!color && !bold)) return text
  return `${color ? `${ESC}38;2;${rgbOf(color)}m` : ''}${bold ? BOLD : ''}${text}${RESET}`
}

const render = (line, color) => line.map(segment => (color ? paint(segment) : segment.text)).join('')

const dayOf = at => new Date(at).setHours(0, 0, 0, 0)
const twoDigits = value => String(value).padStart(2, '0')

export function clockOf(at) {
  const date = new Date(at)
  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`
}

export function shortStampOf(at) {
  const date = new Date(at)
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}, ${clockOf(at)}`
}

function stampOf(at) {
  const date = new Date(at)
  const day = `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`
  return `${day} · ${clockOf(at)}`
}

const NOW_BELOW = MINUTE
const AGE_STEPS = [
  { below: 90 * MINUTE, unit: MINUTE, word: 'min' },
  { below: 36 * HOUR, unit: HOUR, word: 'h' },
  { below: Infinity, unit: DAY, word: 'd' },
]
const ageStepOf = ms => AGE_STEPS.find(step => ms < step.below) ?? AGE_STEPS.at(-1)

export function elapsed(ms) {
  if (ms < NOW_BELOW) return 'now'
  const { unit, word } = ageStepOf(ms)
  return `${Math.floor(ms / unit)} ${word}`
}

function ageChangeAt(since, now) {
  const ms = now - since
  if (ms < NOW_BELOW) return since + NOW_BELOW
  const { unit } = ageStepOf(ms)
  return since + (Math.floor(ms / unit) + 1) * unit
}

const pullRequestsOf = github => (github ? { open: github.open, merged: github.merged } : null)
const viewsOf = (sprint, lanes, github) => (sprint.kind === 'read' ? pieceViewsOf(sprint.pieces, lanes, pullRequestsOf(github)) : [])

function boardOf(data, now) {
  const prs = (data.github?.open ?? []).map(({ repo, number, title, branch, isDraft }) => ({ repo, number, title, branch, isDraft }))
  return { ...data, prs, views: viewsOf(data.sprint, data.lanes, data.github), runs: runsOf(data.status), now }
}

function runsOf(status) {
  const runs = new Map()
  if (status?.kind !== 'read') return runs
  const add = ({ holder, what }, state) => {
    const names = holder.split('+').map(name => name.trim()).filter(Boolean)
    const whats = what.split(RUN_JOIN).map(each => each.trim())
    names.forEach((name, index) => {
      const key = name.toLowerCase()
      if (!runs.has(key)) runs.set(key, { state, what: whats.length === names.length ? whats[index] : what.trim() })
    })
  }
  if (status.slot) add(status.slot, 'running')
  for (const entry of status.queue) add(entry, 'waiting')
  return runs
}

const runOf = (lane, board) => board.runs.get(lane.name.toLowerCase())
const runTextOf = run => (run.what ? `${RUNS[run.state].label} · ${run.what}` : RUNS[run.state].label)

const titleOf = (name, detail = '') => [span(name, GRAY, true), ...(detail ? [span('  '), span(detail, GRAY)] : [])]
const subagentCountOf = lanes => lanes.reduce((count, lane) => count + lane.subagents.length, 0)

function headerOf(board, width) {
  const title = [span('FACTORY BOARD', WHITE, true)]
  const clock = [span(`${stampOf(board.now)} · ${LIVE_TEXT}`, GRAY)]
  return [spread(title, clock, width), statusOf(board)]
}

const statusOf = board => joined([sprintItemOf(board), ...statusItemsOf(board.status), subagentsItemOf(board.lanes), ramItemOf(board.ramMb)], '    ')

function statusItemsOf(status) {
  if (status.kind === 'missing') return [[span('No status file yet.', GRAY)]]
  if (status.kind === 'unreadable') return [[span("The status file can't be read.", YELLOW)]]
  return [slotItemOf(status.slot), queueItemOf(status.queue)]
}

const sprintItemOf = board => [...staleItemOf(board), ...sprintFiguresOf(board)]

function sprintFiguresOf({ sprint, views }) {
  if (sprint.kind === 'missing') return [span('No sprint file yet.', GRAY)]
  if (sprint.kind === 'unreadable') return [span("The sprint file can't be read.", YELLOW)]
  const { done, total } = countsOf(views)
  return [...sprintNameOf(sprint.name), span(' '), ...barOf(done, total), span(' '), span(`${done}/${total}`, WHITE)]
}

function staleItemOf({ status, now }) {
  return isStale(status, now) ? [span(`⚠ Status is from ${elapsed(now - status.updatedAt)} ago ·`, YELLOW), span(' ')] : []
}

function sprintNameOf(name) {
  const label = 'Sprint '
  return name.startsWith(label) ? [span(label, GRAY), span(name.slice(label.length), WHITE)] : [span(name, WHITE)]
}

function barOf(done, total) {
  const eighths = total > 0 ? Math.min(BAR_CELLS * 8, Math.max(0, Math.floor((done * BAR_CELLS * 8) / total))) : 0
  const partial = eighths % 8 ? BAR_PARTIALS[(eighths % 8) - 1] : ''
  const filled = '█'.repeat(Math.floor(eighths / 8)) + partial
  return [span(filled, GREEN), span('░'.repeat(BAR_CELLS - filled.length), RULE)]
}

function slotItemOf(slot) {
  if (!slot) return [span('Slot ', GRAY), span('free', TEXT)]
  return [span('Slot ', GRAY), span(slot.what ? `${slot.holder} · ${slot.what}` : slot.holder, YELLOW)]
}

const queueItemOf = queue => [span('Queue ', GRAY), span(queue.length ? queue.map(({ holder }) => holder).join(', ') : '—', TEXT)]
const subagentsItemOf = lanes => [span('Subagents ', GRAY), span(`${subagentCountOf(lanes)} running`, TEXT)]
const ramItemOf = ramMb => [span('RAM ', GRAY), ramMb == null ? span('—', TEXT) : span(`${(ramMb / 1024).toFixed(1)} GB free`, GREEN)]

function sessionsTitleOf(lanes) {
  const views = Object.keys(VIEWS).flatMap(view => {
    const count = lanes.filter(lane => lane.view === view).length
    return count ? [`${count} ${view}`] : []
  })
  const subagents = subagentCountOf(lanes)
  return titleOf('SESSIONS', [...views, `${subagents} ${subagents === 1 ? 'subagent' : 'subagents'}`].join(' · '))
}

export const taskOf = lane => (lane.view === 'offline' ? 'not running' : lane.task || 'no task yet')
const branchOf = lane => lane.branch || '—'
const ctxOf = lane => (lane.ctx == null ? '—' : `${Math.round(lane.ctx)}%`)
export const seenOf = (lane, now) => (lane.lastSeen == null ? '—' : elapsed(now - lane.lastSeen))
const MODEL_FAMILY = /^claude-([a-z]+)-/
const capitalOf = word => word.charAt(0).toUpperCase() + word.slice(1)

export function modelOf(id) {
  if (id == null) return '—'
  const family = MODEL_FAMILY.exec(id)
  return family ? capitalOf(family[1]) : id
}
const prColorOf = label => (label === '—' ? GRAY : BLUE)

function stepOf(lane) {
  if (lane.view === 'offline') return '—'
  if (lane.view === 'running') return runningStepOf(lane.subagents, lane.background)
  if (lane.view === 'idle') return 'done'
  return lane.now || '—'
}

function prLabelOf(lane, board) {
  if (!board.github) return lane.pr == null ? '—' : `#${lane.pr}`
  const pr = prOf(lane, board.prs)
  return pr ? `#${pr.number}${pr.isDraft ? ' draft' : ''}` : '—'
}

const REVIEWER = 'pr-reviewer'
const BUILDER = 'builder'
const PR_NUMBER = /#(\d+)/

const repoNameOf = repo => repo.split('/').pop()

function reviewedPrOf(subagent, prs) {
  const number = Number(subagent.what.match(PR_NUMBER)?.[1])
  const numbered = prs.filter(pr => pr.number === number)
  return numbered.find(pr => subagent.what.includes(repoNameOf(pr.repo))) ?? (numbered.length === 1 ? numbered[0] : null)
}

function wordsOf(branch) {
  const words = branch.split('/').pop().replaceAll('-', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function pieceOf(lane, prs) {
  const pr = prOf(lane, prs)
  if (pr) return shortTitleOf(pr.title)
  return lane.branch ? wordsOf(lane.branch) : null
}

export function subjectOf(subagent, lane, board) {
  if (subagent.type === REVIEWER) {
    const pr = reviewedPrOf(subagent, board.prs)
    return pr ? `#${pr.number} (${shortTitleOf(pr.title)})` : null
  }
  if (subagent.type === BUILDER) {
    const piece = pieceOf(lane, board.prs)
    return piece ? `${piece} · ${subagent.what}` : null
  }
  return null
}

function childLineOf(head, text, time, width, timeOnRight) {
  const room = width - widthOf(head) - time.length - 1
  const what = timeOnRight ? fit(text, room) : clip(text, room)
  return [...head, span(what, TEXT), span(' '), span(time, GRAY)]
}

function subagentLineOf(subagent, lane, board, width, timeOnRight) {
  const head = [span('↳', GRAY), span(' '), span(subagent.type, PINK), span(' '), span(modelOf(subagent.model), GRAY), span(' ')]
  const text = subjectOf(subagent, lane, board) ?? subagent.what
  return childLineOf(head, text, elapsed(board.now - subagent.startedAt), width, timeOnRight)
}

function backgroundLineOf(item, board, width, timeOnRight) {
  const head = [span('↳', GRAY), span(' '), span('●', BLUE), span(' '), span(item.kind, BLUE), span(' ')]
  return childLineOf(head, item.what, elapsed(board.now - item.startedAt), width, timeOnRight)
}

const groupsOf = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size))

const childCountOf = lane => lane.subagents.length + lane.background.length

function cardRowsOf(board, leftWidth) {
  const width = Math.floor((leftWidth - CARD_GAP.length * (CARDS_PER_ROW - 1)) / CARDS_PER_ROW)
  return groupsOf(board.lanes, CARDS_PER_ROW).flatMap(group => {
    const childRows = Math.max(1, ...group.map(childCountOf))
    const cards = group.map(lane => cardOf(lane, board, width, childRows))
    return cards[0].map((_, row) => joined(cards.map(card => card[row]), CARD_GAP))
  })
}

function cardOf(lane, board, width, childRows) {
  const { border } = VIEWS[lane.view]
  const inner = width - 4
  const edge = (left, right) => [span(`${left}${'─'.repeat(width - 2)}${right}`, border)]
  const framed = line => [span('│ ', border), ...padLine(line, inner), span(' │', border)]
  return [topEdgeOf(runOf(lane, board), width, border), ...cardBodyOf(lane, board, inner, childRows).map(framed), edge('╰', '╯')]
}

function topEdgeOf(run, width, border) {
  if (!run) return [span(`╭${'─'.repeat(width - 2)}╮`, border)]
  const text = clip(runTextOf(run), width - 6)
  return [span('╭─ ', border), span(text, RUNS[run.state].color), span(` ${'─'.repeat(width - 5 - text.length)}╮`, border)]
}

function cardBodyOf(lane, board, inner, childRows) {
  const { dot, color } = VIEWS[lane.view]
  return [
    spread([span(dot, color), span(' '), span(lane.name, WHITE, true)], [span(lane.view, color)], inner),
    [span(taskOf(lane), BRIGHT)],
    [span('now ', GRAY), span(stepOf(lane), CYAN)],
    cardFactsOf(lane, board, inner),
    [span('┄'.repeat(inner), DASH)],
    ...cardChildrenOf(lane, board, inner, childRows),
  ]
}

function cardFactsOf(lane, board, inner) {
  const pr = prLabelOf(lane, board)
  const right = [span(`ctx ${ctxOf(lane)}`, GRAY), span('  '), span(seenOf(lane, board.now), GRAY)]
  const branchRoom = inner - widthOf(right) - pr.length - BRANCH_GAP.length - FACTS_MIN_GAP
  const left = [span(clip(branchOf(lane), Math.max(1, branchRoom)), PURPLE), span(BRANCH_GAP), span(pr, prColorOf(pr))]
  return spread(left, right, inner)
}

function cardChildrenOf(lane, board, inner, rows) {
  const subagentLines = lane.subagents.map(subagent => subagentLineOf(subagent, lane, board, inner, true))
  const backgroundLines = lane.background.map(item => backgroundLineOf(item, board, inner, true))
  const lines = [...subagentLines, ...backgroundLines]
  const shown = lines.length ? lines : [[span('no subagents', DIM)]]
  return [...shown, ...Array.from({ length: rows - shown.length }, () => [])]
}

function laneTableOf(board, leftWidth) {
  const taskWidth = Math.max(TASK_MIN_WIDTH, leftWidth - LANE_FIXED_WIDTH)
  const header = joined(
    [
      cell('Session', LANE_COLUMNS.session, GRAY),
      cell('State', LANE_COLUMNS.state, GRAY),
      cell('Task', taskWidth, GRAY),
      cell('Now', LANE_COLUMNS.now, GRAY),
      cell('Branch', LANE_COLUMNS.branch, GRAY),
      cell('PR', LANE_COLUMNS.pr, GRAY),
      cell('Ctx', LANE_COLUMNS.ctx, GRAY),
      cell('Seen', LANE_COLUMNS.seen, GRAY),
    ],
    ' ',
  )
  const subagentLines = lane => lane.subagents.map(subagent => [spaces(SUBAGENT_INDENT), ...subagentLineOf(subagent, lane, board, leftWidth - SUBAGENT_INDENT, false)])
  const backgroundLines = lane => lane.background.map(item => [spaces(SUBAGENT_INDENT), ...backgroundLineOf(item, board, leftWidth - SUBAGENT_INDENT, false)])
  const runLines = lane => {
    const run = runOf(lane, board)
    return run ? [[spaces(SUBAGENT_INDENT), span(clip(runTextOf(run), leftWidth - SUBAGENT_INDENT), RUNS[run.state].color)]] : []
  }
  const rows = board.lanes.flatMap(lane => [laneRowOf(lane, board, taskWidth), ...runLines(lane), ...subagentLines(lane), ...backgroundLines(lane)])
  return [header, [span('─'.repeat(leftWidth), RULE)], ...rows]
}

function laneRowOf(lane, board, taskWidth) {
  const { dot, color } = VIEWS[lane.view]
  const pr = prLabelOf(lane, board)
  return joined(
    [
      [span(`${dot} `, color), span(fit(lane.name, LANE_COLUMNS.session - 2), WHITE, true)],
      cell(lane.view, LANE_COLUMNS.state, color),
      cell(taskOf(lane), taskWidth, BRIGHT),
      cell(stepOf(lane), LANE_COLUMNS.now, CYAN),
      cell(branchOf(lane), LANE_COLUMNS.branch, PURPLE),
      cell(pr, LANE_COLUMNS.pr, prColorOf(pr)),
      cell(ctxOf(lane), LANE_COLUMNS.ctx, GRAY),
      cell(seenOf(lane, board.now), LANE_COLUMNS.seen, GRAY),
    ],
    ' ',
  )
}

function sprintOf(board) {
  const items = board.views
  const edge = (left, right) => [span(`${left}${'─'.repeat(RIGHT_WIDTH - 2)}${right}`, RULE)]
  const framed = line => [span('│ ', RULE), ...padLine(line, SPRINT_INNER), span(' │', RULE)]
  const header = [span(`   ${fit('Piece', PIECE_NAME_WIDTH)}  ${fit('Status', STATUS_WIDTH)}  ${fit('Wave', WAVE_WIDTH)}`, GRAY)]
  const rule = [span('─'.repeat(SPRINT_INNER), DASH)]
  const rows = [...(items.length ? items.map(pieceRowOf) : [piecesNoticeOf(board.sprint)]), ...skippedRowsOf(board.sprint)]
  return [sprintTitleOf(board, items), edge('╭', '╮'), ...[header, rule, ...rows].map(framed), edge('╰', '╯')]
}

function sprintTitleOf(board, items) {
  const name = board.sprint.kind === 'read' ? board.sprint.name.toUpperCase() : 'SPRINT'
  if (!items.length) return titleOf(name)
  const { done, building, waiting } = countsOf(items)
  return titleOf(name, `${done} done · ${building} building · ${waiting} to go`)
}

function pieceRowOf(piece) {
  const style = PIECES[piece.state]
  return joined(
    [
      [span(style.icon, style.color)],
      cell(piece.name, PIECE_NAME_WIDTH, style.name),
      cell(piece.status, STATUS_WIDTH, style.color),
      cell(`w${piece.wave}`, WAVE_WIDTH, GRAY),
    ],
    '  ',
  )
}

function piecesNoticeOf(sprint) {
  if (sprint.kind === 'unreadable') return [span("The sprint file can't be read.", YELLOW)]
  return [span('No pieces in the sprint file yet.', GRAY)]
}

function skippedRowsOf(sprint) {
  if (sprint.kind !== 'read' || sprint.skipped === 0) return []
  return [[span(`${sprint.skipped} ${sprint.skipped === 1 ? 'piece' : 'pieces'} can't be read.`, YELLOW)]]
}

function prTableOf(board, width) {
  const titleWidth = Math.max(TITLE_MIN_WIDTH, width - PR_FIXED_WIDTH)
  const header = joined(
    [
      cell('Repo', PR_COLUMNS.repo, GRAY),
      cell('PR', PR_COLUMNS.number, GRAY),
      cell('Title', titleWidth, GRAY),
      cell('By', PR_COLUMNS.by, GRAY),
      cell('State', PR_COLUMNS.state, GRAY),
      cell('CI', PR_COLUMNS.ci, GRAY),
      cell('Age', PR_COLUMNS.age, GRAY),
    ],
    '  ',
  )
  return [prTitleOf(board.github), header, [span('─'.repeat(width), RULE)], ...prRowsOf(board, titleWidth)]
}

function prTitleOf(github) {
  if (!github) return titleOf('OPEN PRS')
  const running = github.open.filter(pr => pr.ci.kind === 'running').length
  const failed = github.open.filter(pr => pr.ci.kind === 'failed').length
  const counts = [`${github.open.length} open`, running && `${running} running`, failed && `${failed} failed`].filter(Boolean)
  return titleOf('OPEN PRS', counts.join(' · '))
}

function prRowsOf(board, titleWidth) {
  if (!board.github) return [[span('GitHub not read yet.', GRAY)]]
  if (!board.github.open.length) return [[span('No open PRs.', GRAY)]]
  return board.github.open.map(pr => prRowOf(pr, board, titleWidth))
}

function prRowOf(pr, board, titleWidth) {
  const ci = ciOf(pr.ci, board.now)
  return joined(
    [
      cell(repoNameOf(pr.repo), PR_COLUMNS.repo, TEXT),
      cell(`#${pr.number}`, PR_COLUMNS.number, BLUE),
      cell(pr.title, titleWidth, BRIGHT),
      cell(byOf(pr, board), PR_COLUMNS.by, TEXT),
      pr.isDraft ? cell('draft', PR_COLUMNS.state, GRAY) : cell('ready', PR_COLUMNS.state, WHITE),
      cell(ci.text, PR_COLUMNS.ci, ci.color),
      cell(elapsed(board.now - pr.createdAt), PR_COLUMNS.age, GRAY),
    ],
    '  ',
  )
}

function ciOf(ci, now) {
  if (ci.kind === 'failed') return { text: `✗ failed · ${ci.job}`, color: RED }
  if (ci.kind === 'running') return { text: `◌ running · ${elapsed(now - ci.since)}`, color: YELLOW }
  if (ci.kind === 'passed') return { text: `✓ passed · ${ci.billedMinutes} billed min`, color: GREEN }
  if (ci.kind === 'approval') return { text: '⏸ waits for approval', color: GRAY }
  return { text: 'no CI', color: GRAY }
}

const isSamePr = (found, pr) => found != null && found.repo === pr.repo && found.number === pr.number

function byOf(pr, board) {
  const onBranch = board.lanes.find(lane => lane.branch && lane.branch === pr.branch)
  if (onBranch) return onBranch.name
  const worker = board.lanes.find(lane => board.workers.includes(lane.name) && isSamePr(prOf(lane, board.prs), pr))
  if (worker) return worker.name
  if (pr.author === 'app/dependabot') return 'Dependabot'
  if (pr.branch.startsWith('release-please--')) return 'release'
  return '—'
}

export const shortTitleOf = title => title.replace(/^\w+(\([^)]*\))?!?:\s*/, '').split(',')[0].trim()

const mergeEventsOf = github =>
  (github?.merged ?? []).map(pr => ({ at: pr.mergedAt, who: 'Reviewer', what: `merged #${pr.number} ${shortTitleOf(pr.title)}`, color: GREEN }))

function ciEventOf(pr) {
  const { ci } = pr
  const name = `#${pr.number} ${shortTitleOf(pr.title)}`
  if (ci.kind === 'failed' && ci.finishedAt != null) return [{ at: ci.finishedAt, who: 'CI', what: `${name} failed · ${ci.job}`, color: RED }]
  if (ci.kind === 'passed' && ci.finishedAt != null) return [{ at: ci.finishedAt, who: 'CI', what: `${name} passed`, color: GREEN }]
  return []
}

const ciEventsOf = github => (github?.open ?? []).flatMap(ciEventOf)

function startOf(subagent, lane, board) {
  const subject = subjectOf(subagent, lane, board)
  return { at: subagent.startedAt, who: lane.name, what: `started a ${subagent.type}${subject ? ` · ${subject}` : ''}`, color: PINK }
}

const startEventsOf = board => board.lanes.flatMap(lane => lane.subagents.map(subagent => startOf(subagent, lane, board)))

const noteEventsOf = notes => notes.map(note => ({ at: note.at, who: note.who, what: note.what, color: NOTE_COLORS[note.color] ?? TEXT }))

function eventsOf(board) {
  const today = dayOf(board.now)
  return [...mergeEventsOf(board.github), ...ciEventsOf(board.github), ...startEventsOf(board), ...noteEventsOf(board.notes)]
    .filter(event => dayOf(event.at) === today)
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_LIMIT)
}

function recentOf(board) {
  const lines = eventsOf(board).map(event =>
    joined([cell(clockOf(event.at), TIME_WIDTH, GRAY), cell(event.who, WHO_WIDTH, WHITE), [span(clip(event.what, WHAT_WIDTH), event.color)]], '  '),
  )
  return [titleOf('RECENT'), ...(lines.length ? lines : [[span('Nothing yet.', GRAY)]])]
}

const contentWidthOf = columns => Math.max(0, columns - 2 * MARGIN.length)

function bodyOf(board, layout, columns) {
  const width = contentWidthOf(columns)
  const leftWidth = Math.max(LEFT_MIN_WIDTH, width - RIGHT_WIDTH - COLUMN_GAP)
  const lanes = layout.cards ? cardRowsOf(board, leftWidth) : laneTableOf(board, leftWidth)
  const middle = beside([sessionsTitleOf(board.lanes), ...lanes], sprintOf(board), leftWidth)
  const prTable = prTableOf(board, leftWidth)
  const bottom = layout.recent ? beside(prTable, recentOf(board), leftWidth) : prTable
  return [...headerOf(board, width), [], ...middle, [], ...bottom]
}

function layoutOf(board, columns, rows) {
  const fits = layout => !layout.cards || (columns >= CARDS_MIN_COLUMNS && bodyOf(board, layout, columns).length + FOOTER_ROWS <= rows)
  return LAYOUTS.find(fits)
}

function endWithEllipsis(line) {
  const trimmed = trimEnd(line)
  return widthOf(trimmed) ? withEllipsis(trimmed, widthOf(trimmed)) : [span('…')]
}

function fitRows(body, room) {
  if (body.length <= room) return [...body, ...Array.from({ length: room - body.length }, () => [])]
  if (room < 1) return []
  return [...body.slice(0, room - 1), endWithEllipsis(body[room - 1])]
}

const readsTextOf = factoryDir => `Reads ${factoryDir} (lanes, subagents, sprint) and GitHub · no Claude session, no tokens`

function footerOf(board, width) {
  const reads = clip(readsTextOf(board.factoryDir), width - QUIT_TEXT.length - 1)
  return [[span('─'.repeat(width), FOOTER_RULE)], spread([span(reads, GRAY)], [span(QUIT_TEXT, GRAY)], width)]
}

function finish(line, columns) {
  const trimmed = trimEnd(line)
  return trimmed.length ? clipLine([span(MARGIN), ...trimmed], columns) : []
}

export function screenOf(data, now, { columns, rows, color }) {
  const board = boardOf(data, now)
  const layout = layoutOf(board, columns, rows)
  const footer = footerOf(board, contentWidthOf(columns)).slice(FOOTER_ROWS - Math.min(rows, FOOTER_ROWS))
  const lines = [...fitRows(bodyOf(board, layout, columns), rows - footer.length), ...footer]
  return { layout: layout.number, lines: lines.map(line => render(finish(line, columns), color)) }
}

const nextMinuteOf = now => (Math.floor(now / MINUTE) + 1) * MINUTE
const staleFromOf = (status, now) => (status.kind === 'read' && !isStale(status, now) ? status.updatedAt + STATUS_STALE_MS + 1 : Infinity)

function agedTimesOf(data, now) {
  const lanes = data.lanes.flatMap(lane => [lane.lastSeen, ...lane.subagents.map(subagent => subagent.startedAt), ...lane.background.map(item => item.startedAt)])
  const prs = (data.github?.open ?? []).flatMap(pr => [pr.createdAt, ...(pr.ci.kind === 'running' ? [pr.ci.since] : [])])
  const staleSince = isStale(data.status, now) ? [data.status.updatedAt] : []
  return [...lanes, ...prs, ...staleSince].filter(Number.isFinite)
}

export function nextChangeOf(data, now) {
  const ages = agedTimesOf(data, now).map(since => ageChangeAt(since, now))
  const moments = [nextMinuteOf(now), staleFromOf(data.status, now), ...ages]
  return Math.min(...moments.filter(at => at > now))
}
