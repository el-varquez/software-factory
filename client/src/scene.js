const TONES = {
  bright: '#ECEDEF',
  plain: '#C9CDD3',
  quiet: '#8E949D',
  warn: '#E3A23B',
  alert: '#E5534B'
}

const ICON_PARTS = {
  done: '<circle cx="8" cy="8" r="8" fill="#46C37B"></circle><path d="M4.6 8.3 L7 10.6 L11.4 5.8" fill="none" stroke="#0B0C0E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path>',
  running: '<circle cx="8" cy="8" r="6.6" fill="none" stroke="#E3A23B" stroke-width="1.8"></circle><circle cx="8" cy="8" r="3.2" fill="#E3A23B"></circle>',
  waiting: '<circle cx="8" cy="8" r="6.6" fill="none" stroke="#8E949D" stroke-width="1.6"></circle>',
  silent: '<circle cx="8" cy="8" r="8" fill="#E5534B"></circle><path d="M8 4.2 V9" stroke="#0B0C0E" stroke-width="1.9" stroke-linecap="round"></path><circle cx="8" cy="11.6" r="1.1" fill="#0B0C0E"></circle>',
  background: '<circle cx="8" cy="8" r="6" fill="#3B78FF"></circle>'
}

const SEPARATOR = '&nbsp;&nbsp;·&nbsp;&nbsp;'
const LINE_STYLE = 'overflow: visible; fill: none; stroke: #3A3F47; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round'
const LIT_LINE_STYLE = 'overflow: visible; fill: none; stroke: #46C37B; stroke-width: 2.5; stroke-linecap: round'
const NODE_BOX = 'box-sizing: border-box; padding: 0 16px; display: flex; align-items: center; gap: 10px;'
const CARD_LOOK = 'background: #16181C; border: 1px solid #2A2D33;'

const TOP_NODE_LEFTS = { Orchestrator: 88, Adviser: 400, Reviewer: 1120 }
const NODE_TOP = 398
const NODE_WIDTH = 232
const NODE_HEIGHT = 64
const WORKER_LEFT = 736
const WORKERS_MIN_TOP = 206
const WORKER_WIDTH = 280
const WORKER_GAP = 20
const CARD_PADDING_BELOW_CHILDREN = 4
const ROW_HEIGHT = 64
const CHILD_STEP = 52
const CHILD_HEIGHT = 44
const CHILD_WIDTH = 216
const PANEL_TOP = 88
const PANEL_MIN_BOTTOM = 660
const PANEL_BELOW_GRAPH = 100
const CANVAS_MIN_WIDTH = 1440
const PANEL_LEFT = 40
const PANEL_WIDTH = CANVAS_MIN_WIDTH - 2 * PANEL_LEFT
const HEADER_WIDTH = 1160
const CANVAS_MIN_HEIGHT = 900
const COLUMN_START = 72
const WAVE_WIDTH = 560
const WAVE_HEADER_STEP = 36
const WAVE_GAP = 20
const ROW_STEP = 28

const ACTIVITY_LEFT = 704
const ACTIVITY_WIDTH = PANEL_LEFT + PANEL_WIDTH - 32 - ACTIVITY_LEFT
const TITLE_STEP = 36
const LINE_STEP = 24
const ENTRY_GAP = 16
const SECTION_GAP = 24
const INDENT = 24

const waveHeightOf = wave => WAVE_HEADER_STEP + ROW_STEP * wave.pieces.length + WAVE_GAP

const toneOf = tone => TONES[tone] ?? TONES.quiet

const escaped = text => String(text)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

const fragment = (key, html) => ({
  key,
  html: html.replace(/^<(\w+)/, (_, tag) => `<${tag} data-key="${escaped(key)}"`)
})

const iconOf = (icon, size) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true" style="flex: none">${ICON_PARTS[icon] ?? ICON_PARTS.waiting}</svg>`

const sessionNamed = (view, name) => view.sessions.find(session => session.name === name)

function panelOf(bottom) {
  return fragment('panel', `<div style="position: absolute; left: ${PANEL_LEFT}px; top: ${PANEL_TOP}px; width: ${PANEL_WIDTH}px; height: ${bottom - PANEL_TOP}px; box-sizing: border-box; background: #0F1114; border: 1px solid #1F2227; border-radius: 14px"></div>`)
}

function edgePath(start, end, width) {
  if (start === end) return `M 4 ${start} H ${width - 4}`
  const direction = end > start ? 1 : -1
  const radius = Math.min(12, Math.abs(end - start) / 2)
  const bend = width / 2
  return `M 4 ${start} H ${bend - 12} Q ${bend} ${start} ${bend} ${start + direction * radius} V ${end - direction * radius} Q ${bend} ${end} ${bend + 12} ${end} H ${width - 4}`
}

const workingLightOf = path => `<path class="working" pathLength="1" d="${path}"></path>`

const isWorking = session => session.icon === 'running'

function edgeOf(key, label, from, to, working) {
  const left = from.x - 4
  const top = Math.min(from.y, to.y) - 4
  const width = to.x - from.x + 8
  const height = Math.abs(to.y - from.y) + 8
  const path = edgePath(from.y - top, to.y - top, width)
  const light = working ? workingLightOf(path) : ''
  return fragment(key, `<svg role="img" aria-label="${escaped(label)}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="position: absolute; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px; ${LINE_STYLE}"><path d="${path}"></path>${light}</svg>`)
}

function connectorOf(key, label, left, top, childMiddle) {
  const height = childMiddle - top + 4
  const path = `M 4 4 V ${height - 16} Q 4 ${height - 4} 16 ${height - 4} H 28`
  return fragment(key, `<svg role="img" aria-label="${escaped(label)}" width="32" height="${height}" viewBox="0 0 32 ${height}" style="position: absolute; left: ${left}px; top: ${top}px; width: 32px; height: ${height}px; ${LINE_STYLE}"><path d="${path}"></path>${workingLightOf(path)}</svg>`)
}

function dotOf(key, x, y, ring) {
  return fragment(key, `<div aria-hidden="true" style="position: absolute; left: ${x - 5}px; top: ${y - 5}px; width: 10px; height: 10px; box-sizing: border-box; border-radius: 50%; background: #4A5059; border: 2px solid ${ring}"></div>`)
}

function itemHtml({ label, value, tone }) {
  const cut = label === 'Slot' ? ' class="cut-inline"' : ''
  const valueHtml = `<span${cut} style="color: ${toneOf(tone)}">${escaped(value)}</span>`
  return label ? `${escaped(label)} ${valueHtml}` : valueHtml
}

function headerOf(view, connected) {
  const parts = [...view.status.map(itemHtml), escaped(view.stamp)]
  const colour = connected ? '#46C37B' : '#8E949D'
  const word = connected ? 'live' : 'offline'
  const dot = `<span class="dot" style="display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: ${colour}; vertical-align: 1px"></span>`
  return fragment('header', `<div class="header" style="position: absolute; left: ${PANEL_LEFT + PANEL_WIDTH - HEADER_WIDTH}px; top: 34px; width: ${HEADER_WIDTH}px; text-align: right; color: #8E949D">${parts.join(SEPARATOR)}&nbsp;&nbsp;${dot}&nbsp;<span style="color: ${colour}">${word}</span></div>`)
}

function sprintFragments(sprint) {
  const nameStyle = 'position: absolute; left: 72px; top: 116px; font-size: 15px; font-weight: 600'
  if (sprint.notice) {
    return [fragment('sprint-name', `<div style="${nameStyle}; color: ${toneOf(sprint.notice.tone)}">${escaped(sprint.notice.text)}</div>`)]
  }
  const bar = `linear-gradient(90deg, #46C37B ${sprint.pct}%, #2A2D33 ${sprint.pct}%)`
  return [
    fragment('sprint-name', `<div style="${nameStyle}; color: #ECEDEF">${escaped(sprint.name)}</div>`),
    fragment('sprint-line', `<div style="position: absolute; left: 72px; top: 142px; color: #8E949D"><span style="display: inline-block; width: 72px; height: 4px; border-radius: 2px; background: ${bar}; vertical-align: 3px; margin-right: 10px"></span>${escaped(sprint.line)}</div>`)
  ]
}

const tokensHtml = tokens => (tokens ? `<span style="float: right; margin-left: 8px; font-size: 13px; color: #8E949D">${escaped(tokens)}</span>` : '')

const sessionContent = session =>
  `${iconOf(session.icon, 16)}<span style="flex: 1; min-width: 0; line-height: 20px"><span style="float: right; font-size: 13px; color: ${toneOf(session.ageTone)}">${escaped(session.age)}</span><b style="font-weight: 600; font-size: 14px; color: #ECEDEF">${escaped(session.name)}</b><br>${tokensHtml(session.tokens)}<span class="cut" style="font-size: 13px; color: #8E949D">${escaped(session.line)}</span></span>`

function nodeOf({ session, left, top }) {
  return fragment(`node-${session.name}`, `<div style="position: absolute; left: ${left}px; top: ${top}px; width: ${NODE_WIDTH}px; height: ${NODE_HEIGHT}px; ${NODE_BOX} ${CARD_LOOK} border-radius: 10px;">${sessionContent(session)}</div>`)
}

function rowOf(row) {
  return fragment(`row-${row.session.name}`, `<div style="position: absolute; left: ${WORKER_LEFT}px; top: ${row.top}px; width: ${WORKER_WIDTH}px; height: ${ROW_HEIGHT}px; ${NODE_BOX}">${sessionContent(row.session)}</div>`)
}

const modelSpanOf = model => (model ? ` <span style="color: #8E949D">${escaped(model)}</span>` : '')

function childOf(key, child, left, top) {
  return fragment(key, `<div style="position: absolute; left: ${left}px; top: ${top}px; width: ${CHILD_WIDTH}px; height: ${CHILD_HEIGHT}px; box-sizing: border-box; padding: 0 12px; display: flex; align-items: center; gap: 8px; ${CARD_LOOK} border-radius: 8px">${iconOf(child.icon ?? 'running', 12)}<span style="flex: 1; min-width: 0; font-size: 13px; line-height: 17px"><span style="float: right; color: #8E949D">${escaped(child.age)}</span><b style="font-weight: 600; color: #ECEDEF">${escaped(child.type)}</b>${modelSpanOf(child.model)}<br><span class="cut" style="color: #8E949D">${escaped(child.line)}</span></span></div>`)
}

const cardHeightOf = childCount =>
  ROW_HEIGHT + (childCount ? CHILD_STEP * childCount + CARD_PADDING_BELOW_CHILDREN : 0)

const workersTopOf = (view, lineTop) =>
  lineTop - WORKER_GAP - cardHeightOf(sessionNamed(view, view.workers[0]).subagents.length)

const lineTopOf = view => NODE_TOP + Math.max(0, WORKERS_MIN_TOP - workersTopOf(view, NODE_TOP))

function topNodesOf(view, top) {
  const bottom = top + NODE_HEIGHT
  return Object.entries(TOP_NODE_LEFTS).map(([name, left]) => {
    const session = sessionNamed(view, name)
    const children = session.subagents.map((child, index) => ({
      child,
      left: left + 48,
      top: bottom + 24 + CHILD_STEP * index
    }))
    return { session, left, top, centre: top + NODE_HEIGHT / 2, bottom, children }
  })
}

function rowsOf(view, lineTop) {
  let top = workersTopOf(view, lineTop)
  return view.workers.map(name => {
    const session = sessionNamed(view, name)
    const row = { session, top, centre: top + ROW_HEIGHT / 2, height: cardHeightOf(session.subagents.length) }
    row.children = session.subagents.map((child, index) => ({
      child,
      left: WORKER_LEFT + 48,
      top: top + ROW_HEIGHT + 4 + CHILD_STEP * index
    }))
    top += row.height + WORKER_GAP
    return row
  })
}

function edgeFragments(nodes, rows, reviewing) {
  const [orchestrator, adviser, reviewer] = nodes
  const out = node => ({ x: node.left + NODE_WIDTH, y: node.centre })
  const into = node => ({ x: node.left, y: node.centre })
  return [
    edgeOf('edge-Orchestrator-Adviser', 'From Orchestrator to Adviser', out(orchestrator), into(adviser), isWorking(adviser.session)),
    ...rows.map(row => edgeOf(`edge-Adviser-${row.session.name}`, `From Adviser to ${row.session.name}`, out(adviser), { x: WORKER_LEFT, y: row.centre }, isWorking(row.session))),
    ...rows.map(row => edgeOf(`edge-${row.session.name}-Reviewer`, `From ${row.session.name} to Reviewer`, { x: WORKER_LEFT + WORKER_WIDTH, y: row.centre }, into(reviewer), isWorking(reviewer.session) && reviewing.includes(row.session.name)))
  ]
}

function topConnectorFragments(nodes) {
  return nodes.flatMap(({ session, left, bottom, children }) =>
    children.map(({ child, top }) => connectorOf(
      `connector-${session.name}-${child.id}`,
      `${session.name}'s ${child.type}`,
      left + 20,
      bottom - 4,
      top + CHILD_HEIGHT / 2
    )))
}

function rowConnectorFragments(rows) {
  return rows.flatMap(row =>
    row.children.map(({ child, top }) => connectorOf(
      `connector-${row.session.name}-${child.id}`,
      `${row.session.name}'s ${child.type}`,
      WORKER_LEFT + 20,
      row.top + 40,
      top + CHILD_HEIGHT / 2
    )))
}

function workerCardFragments(rows) {
  const label = fragment('workers-label', `<div style="position: absolute; left: ${WORKER_LEFT}px; top: ${rows[0].top - 26}px; font-size: 13px; font-weight: 600; color: #ECEDEF">Workers</div>`)
  const cards = rows.map(row =>
    fragment(`card-${row.session.name}`, `<div style="position: absolute; left: ${WORKER_LEFT}px; top: ${row.top}px; width: ${WORKER_WIDTH}px; height: ${row.height}px; box-sizing: border-box; ${CARD_LOOK} border-radius: 10px"></div>`))
  return [label, ...cards]
}

function dotFragments(nodes, rows) {
  const [orchestrator, adviser, reviewer] = nodes
  const rightOf = node => node.left + NODE_WIDTH
  const ring = '#0F1114'
  const edgeDots = [
    dotOf('dot-Orchestrator-out', rightOf(orchestrator), orchestrator.centre, ring),
    dotOf('dot-Adviser-in', adviser.left, adviser.centre, ring),
    dotOf('dot-Adviser-out', rightOf(adviser), adviser.centre, ring),
    ...rows.flatMap(row => [
      dotOf(`dot-${row.session.name}-in`, WORKER_LEFT, row.centre, ring),
      dotOf(`dot-${row.session.name}-out`, WORKER_LEFT + WORKER_WIDTH, row.centre, ring)
    ]),
    dotOf('dot-Reviewer-in', reviewer.left, reviewer.centre, ring)
  ]
  const topChildDots = nodes.flatMap(({ session, left, bottom, children }) => children.length === 0 ? [] : [
    dotOf(`dot-start-${session.name}`, left + 24, bottom, ring),
    ...children.map(({ child, left: childLeft, top }) =>
      dotOf(`dot-end-${session.name}-${child.id}`, childLeft, top + CHILD_HEIGHT / 2, ring))
  ])
  const rowChildDots = rows.flatMap(row => row.children.map(({ child, left, top }) =>
    dotOf(`dot-end-${row.session.name}-${child.id}`, left, top + CHILD_HEIGHT / 2, '#16181C')))
  return [...edgeDots, ...topChildDots, ...rowChildDots]
}

function flowFragments(flow, nodes) {
  const [orchestrator, adviser] = nodes
  const isBetweenThem = flow && [flow.from, flow.to].sort().join() === 'Adviser,Orchestrator'
  if (!isBetweenThem) return []
  const left = orchestrator.left + NODE_WIDTH - 4
  const width = adviser.left - orchestrator.left - NODE_WIDTH + 8
  const [start, end] = flow.from === 'Orchestrator' ? [4, width - 4] : [width - 4, 4]
  return [fragment(`flow-${flow.id}`, `<svg aria-hidden="true" class="flow" width="${width}" height="8" viewBox="0 0 ${width} 8" style="position: absolute; left: ${left}px; top: ${orchestrator.centre - 4}px; width: ${width}px; height: 8px; ${LIT_LINE_STYLE}"><path pathLength="1" d="M ${start} 4 H ${end}"></path></svg>`)]
}

function legendOf(top) {
  const entry = (icon, word) => `<span style="display: inline-flex; align-items: center; gap: 6px">${iconOf(icon, 12)}${word}</span>`
  const entries = [entry('done', 'Done'), entry('running', 'Running'), entry('waiting', 'Waiting'), entry('silent', 'Silent'), entry('background', 'Background')]
  return fragment('legend', `<div style="position: absolute; left: 72px; top: ${top}px; display: flex; gap: 20px; color: #8E949D">${entries.join('')}</div>`)
}

function boardFragments(board, panelBottom) {
  const counts = board.counts ? `&nbsp;&nbsp;&nbsp;${escaped(board.counts)}` : ''
  const title = fragment('board-title', `<div style="position: absolute; left: 72px; top: ${panelBottom + 32}px; color: #8E949D"><span style="font-size: 15px; font-weight: 600; color: #ECEDEF">Sprint board</span>${counts}</div>`)
  const firstWaveTop = panelBottom + 68
  const rowsTop = firstWaveTop + WAVE_HEADER_STEP
  const waveTops = board.waves.map((_, index) =>
    firstWaveTop + board.waves.slice(0, index).reduce((sum, wave) => sum + waveHeightOf(wave), 0))
  const waves = board.waves.flatMap((wave, index) => {
    const top = waveTops[index]
    const header = fragment(`wave-${index}`, `<div style="position: absolute; left: ${COLUMN_START}px; top: ${top}px; width: ${WAVE_WIDTH}px; padding-bottom: 8px; border-bottom: 1px solid #23262B; color: #8E949D">${escaped(wave.title)}</div>`)
    const pieces = wave.pieces.map((piece, row) =>
      fragment(`piece-${index}-${row}`, `<div style="position: absolute; left: ${COLUMN_START}px; top: ${top + WAVE_HEADER_STEP + ROW_STEP * row}px; width: ${WAVE_WIDTH}px; display: flex; align-items: center; gap: 8px">${iconOf(piece.icon, 12)}<span class="cut" style="flex: 1; min-width: 0; color: ${toneOf(piece.nameTone)}">${escaped(piece.name)}</span><span style="color: #8E949D">${escaped(piece.status)}</span></div>`))
    return [header, ...pieces]
  })
  const lastWave = board.waves.at(-1)
  const nextRowTop = lastWave
    ? waveTops.at(-1) + WAVE_HEADER_STEP + ROW_STEP * lastWave.pieces.length
    : rowsTop + (board.notice ? ROW_STEP : 0)
  const noticeAt = (key, notice, top) =>
    fragment(key, `<div style="position: absolute; left: 72px; top: ${top}px; color: ${toneOf(notice.tone)}">${escaped(notice.text)}</div>`)
  const notices = [
    ...(board.notice ? [noticeAt('board-notice', board.notice, rowsTop)] : []),
    ...(board.skipped ? [noticeAt('board-skipped', board.skipped, nextRowTop)] : [])
  ]
  const lastRowTop = board.skipped ? nextRowTop : nextRowTop - ROW_STEP
  return {
    fragments: [title, ...waves, ...notices],
    width: CANVAS_MIN_WIDTH,
    height: Math.max(CANVAS_MIN_HEIGHT, lastRowTop + 80)
  }
}

const ageHtml = age => `<span style="float: right; margin-left: 8px; color: #8E949D">${escaped(age)}</span>`

function lineAt(key, top, html, indent = 0) {
  return fragment(key, `<div style="position: absolute; left: ${ACTIVITY_LEFT + indent}px; top: ${top}px; width: ${ACTIVITY_WIDTH - indent}px; font-size: 13px; line-height: 20px; color: #8E949D">${html}</div>`)
}

const titleAt = (key, top, text) =>
  fragment(key, `<div style="position: absolute; left: ${ACTIVITY_LEFT}px; top: ${top}px; font-size: 15px; font-weight: 600; color: #ECEDEF">${text}</div>`)

const activityDetailOf = child => (child.model ? `${escaped(child.model)} · ${escaped(child.line)}` : escaped(child.line))
const activityIconOf = child => (child.icon ? `${iconOf(child.icon, 10)} ` : '')
const activityChildHtml = child =>
  `${ageHtml(child.age)}<span class="cut">${activityIconOf(child)}<b style="font-weight: 600; color: #C9CDD3">${escaped(child.type)}</b> <span style="color: #8E949D">${activityDetailOf(child)}</span></span>`

function entryFragments(entry, top) {
  const head = lineAt(`activity-${entry.name}`, top, `${ageHtml(entry.age)}<span class="cut"><b style="font-weight: 600; color: #ECEDEF">${escaped(entry.name)}</b>&nbsp;&nbsp;<span style="color: #C9CDD3">${escaped(entry.step)}</span></span>`)
  const task = lineAt(`activity-${entry.name}-task`, top + LINE_STEP, `<span class="cut">${escaped(entry.task)}</span>`, INDENT)
  const subagents = entry.subagents.map((child, index) => lineAt(`activity-${entry.name}-${child.id}`, top + LINE_STEP * (2 + index), activityChildHtml(child), INDENT))
  return { fragments: [head, task, ...subagents], bottom: top + LINE_STEP * (2 + entry.subagents.length) }
}

function activityFragments(activity, recent, panelBottom) {
  if (!activity.length && !recent.length) return { fragments: [], bottom: 0 }
  const titleTop = panelBottom + 32
  const fragments = [titleAt('activity-title', titleTop, 'Activity')]
  let top = titleTop + TITLE_STEP
  let bottom = top + LINE_STEP
  if (!activity.length) fragments.push(lineAt('activity-none', top, 'Nobody is working right now.'))
  for (const entry of activity) {
    const placed = entryFragments(entry, top)
    fragments.push(...placed.fragments)
    bottom = placed.bottom
    top = bottom + ENTRY_GAP
  }
  if (!recent.length) return { fragments, bottom }
  const recentTop = bottom + SECTION_GAP
  fragments.push(titleAt('recent-title', recentTop, 'Recent'))
  recent.forEach((note, index) =>
    fragments.push(lineAt(`recent-${index}`, recentTop + TITLE_STEP + LINE_STEP * index, `${ageHtml(note.age)}<span class="cut"><b style="font-weight: 600; color: #C9CDD3">${escaped(note.who)}</b> ${escaped(note.what)}</span>`)))
  return { fragments, bottom: recentTop + TITLE_STEP + LINE_STEP * recent.length }
}

export function sceneOf(view, connected) {
  const lineTop = lineTopOf(view)
  const nodes = topNodesOf(view, lineTop)
  const rows = rowsOf(view, lineTop)
  const graphBottoms = [
    ...rows.map(row => row.top + row.height),
    lineTop + NODE_HEIGHT,
    ...nodes.flatMap(({ children }) => children.map(({ top }) => top + CHILD_HEIGHT))
  ]
  const panelBottom = Math.max(PANEL_MIN_BOTTOM, Math.max(...graphBottoms) + PANEL_BELOW_GRAPH)
  const [orchestrator, adviser, reviewer] = nodes
  const board = boardFragments(view.board, panelBottom)
  const activity = activityFragments(view.activity ?? [], view.recent ?? [], panelBottom)
  const fragments = [
    panelOf(panelBottom),
    ...edgeFragments(nodes, rows, view.reviewing ?? []),
    ...flowFragments(view.flow, nodes),
    ...topConnectorFragments(nodes),
    fragment('title', '<div style="position: absolute; left: 64px; top: 30px; font-size: 18px; font-weight: 700; color: #ECEDEF">Factory Board</div>'),
    headerOf(view, connected),
    ...sprintFragments(view.sprint),
    nodeOf(orchestrator),
    nodeOf(adviser),
    ...workerCardFragments(rows),
    ...rowConnectorFragments(rows),
    ...rows.map(rowOf),
    ...rows.flatMap(row => row.children.map(({ child, left, top }) => childOf(`child-${row.session.name}-${child.id}`, child, left, top))),
    nodeOf(reviewer),
    ...nodes.flatMap(({ session, children }) => children.map(({ child, left, top }) => childOf(`child-${session.name}-${child.id}`, child, left, top))),
    ...dotFragments(nodes, rows),
    legendOf(panelBottom - 44),
    ...board.fragments,
    ...activity.fragments
  ]
  const height = Math.max(board.height, activity.bottom + 80)
  return { width: board.width, height, fragments }
}
