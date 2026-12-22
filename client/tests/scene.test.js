import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sceneOf } from '../src/scene.js'

const MOCK_VIEW = {
  stamp: 'Mon 7 Dec, 14:49',
  status: [
    { label: 'Slot', value: 'free', tone: 'plain' },
    { label: 'Queue', value: 'empty', tone: 'plain' }
  ],
  workers: ['Worker-1', 'Worker-2', 'Worker-3'],
  sprint: { name: 'Example sprint', pct: 83.3, line: '5 of 6 done · Release 0.2.0 waits on #12' },
  sessions: [
    { name: 'Orchestrator', icon: 'done', age: 'now', ageTone: 'quiet', line: 'Plan is with Worker-1', tokens: '182k / 1M', subagents: [] },
    { name: 'Adviser', icon: 'done', age: '3 min', ageTone: 'quiet', line: 'Login page, revision', tokens: '96k / 1M', subagents: [] },
    {
      name: 'Worker-1',
      icon: 'running',
      age: 'now',
      ageTone: 'quiet',
      line: 'add the login page',
      tokens: '141k / 1M',
      subagents: [{ id: 'c1', type: 'builder', model: 'Haiku', line: 'Login page · slice B', age: '4 min' }]
    },
    { name: 'Worker-2', icon: 'silent', age: '12 min', ageTone: 'alert', line: 'add the search box', tokens: '58k / 200k', subagents: [] },
    { name: 'Worker-3', icon: 'done', age: '8 min', ageTone: 'quiet', line: '#11 merged', tokens: '', subagents: [] },
    {
      name: 'Reviewer',
      icon: 'waiting',
      age: '7 min',
      ageTone: 'quiet',
      line: '#12 Release 0.2.0',
      tokens: '310k / 1M',
      subagents: [{ id: 'r1', type: 'pr-reviewer', model: 'Opus', line: '#10 (Settings page)', age: '3 min' }]
    }
  ],
  flow: { from: 'Orchestrator', to: 'Adviser', id: 'mxcwtd2w' },
  reviewing: [],
  board: {
    counts: '5 done · 0 building · 1 to go',
    waves: [
      {
        title: 'Wave 1',
        pieces: [
          { name: 'Design sample', icon: 'done', nameTone: 'plain', status: 'published' },
          { name: 'Page layout', icon: 'done', nameTone: 'plain', status: 'merged #8' },
          { name: 'Search route (api)', icon: 'done', nameTone: 'plain', status: 'merged #7' }
        ]
      },
      {
        title: 'Wave 2',
        pieces: [
          { name: 'Settings page', icon: 'done', nameTone: 'plain', status: 'merged #10' },
          { name: 'Dashboard', icon: 'done', nameTone: 'plain', status: 'merged #11' },
          { name: 'Release 0.2.0', icon: 'waiting', nameTone: 'bright', status: 'waiting · #12' }
        ]
      }
    ],
    notice: null,
    skipped: null
  }
}

const mockLines = () =>
  readFileSync(new URL('../assets/mock-up.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n').split('\n')

const plain = html => html.replace(/ (?:data-key|class)="[^"]*"/g, '')

const viewWith = change => {
  const view = structuredClone(MOCK_VIEW)
  change(view)
  return view
}

const sessionOf = (view, name) => view.sessions.find(session => session.name === name)

const htmlOf = (scene, key) => {
  const found = scene.fragments.find(fragment => fragment.key === key)
  assert.ok(found, `no fragment ${key}`)
  return found.html
}

const topOf = html => Number(/top: (\d+)px/.exec(html)[1])

const heightOf = html => Number(/height: (\d+)px/.exec(html)[1])

test('the staged view draws lines 18 to 67 of the mock-up one for one, in order', () => {
  const expected = mockLines().slice(17, 67)
  const actual = sceneOf(MOCK_VIEW, true).fragments.map(fragment => plain(fragment.html))
  assert.equal(actual.length, expected.length)
  expected.forEach((line, index) => assert.equal(actual[index], line, `mock-up line ${index + 18}`))
})

test('the staged view keeps the 1440 canvas and grows down to its last wave', () => {
  const scene = sceneOf(MOCK_VIEW, true)
  assert.equal(scene.width, 1440)
  assert.equal(scene.height, 1040)
})

test('every fragment has a unique key and carries it as data-key', () => {
  const { fragments } = sceneOf(MOCK_VIEW, true)
  assert.equal(new Set(fragments.map(fragment => fragment.key)).size, fragments.length)
  for (const { key, html } of fragments) assert.ok(html.includes(` data-key="${key}"`), key)
})

test('a session that is offline shows the waiting icon, not running and a dash', () => {
  const view = viewWith(draft => {
    Object.assign(sessionOf(draft, 'Worker-2'), { icon: 'waiting', age: '—', ageTone: 'quiet', line: 'not running' })
  })
  const html = plain(htmlOf(sceneOf(view, true), 'row-Worker-2'))
  assert.ok(html.includes('<circle cx="8" cy="8" r="6.6" fill="none" stroke="#8E949D" stroke-width="1.6"></circle>'))
  assert.ok(html.includes('<span style="float: right; font-size: 13px; color: #8E949D">—</span>'))
  assert.ok(html.includes('>not running</span>'))
})

test('a held slot is cut by CSS at 280 px, not by an inline style', () => {
  const view = viewWith(draft => {
    draft.status[0] = { label: 'Slot', value: 'Worker-2 · S6 make checks', tone: 'plain' }
    draft.status[1] = { label: 'Queue', value: 'Worker-1, Worker-3', tone: 'plain' }
  })
  const html = htmlOf(sceneOf(view, true), 'header')
  assert.ok(html.includes('Slot <span class="cut-inline" style="color: #C9CDD3">Worker-2 · S6 make checks</span>'))
  assert.ok(html.includes('Queue <span style="color: #C9CDD3">Worker-1, Worker-3</span>'))
})

test('the header carries the one-line class, with the slot free or held long with two queued', () => {
  const held = viewWith(draft => {
    draft.status[0] = { label: 'Slot', value: 'Worker-2 · Settings page: run every test of the page, then check it in two window sizes', tone: 'plain' }
    draft.status[1] = { label: 'Queue', value: 'Worker-1, Worker-3', tone: 'plain' }
  })
  for (const view of [MOCK_VIEW, held]) {
    const headers = sceneOf(view, true).fragments.filter(fragment => fragment.key === 'header')
    assert.equal(headers.length, 1)
    assert.match(headers[0].html, /^<div data-key="header" class="header" style="/)
  }
})

test('a status notice and a stale item fill the header with no label', () => {
  const view = viewWith(draft => {
    draft.status = [
      { label: '', value: '⚠ Status is from 2 h ago', tone: 'warn' },
      { label: '', value: 'No status file yet.', tone: 'quiet' }
    ]
  })
  const html = htmlOf(sceneOf(view, true), 'header')
  assert.ok(html.includes('color: #8E949D">' + '<span style="color: #E3A23B">⚠ Status is from 2 h ago</span>&nbsp;&nbsp;·&nbsp;&nbsp;<span style="color: #8E949D">No status file yet.</span>&nbsp;&nbsp;·&nbsp;&nbsp;Mon 7 Dec, 14:49'))
})

test('a sprint notice takes the name place in its tone and draws no bar', () => {
  const view = viewWith(draft => {
    draft.sprint = { notice: { text: "The sprint file can't be read.", tone: 'warn' } }
  })
  const scene = sceneOf(view, true)
  assert.equal(
    plain(htmlOf(scene, 'sprint-name')),
    '<div style="position: absolute; left: 72px; top: 116px; font-size: 15px; font-weight: 600; color: #E3A23B">The sprint file can\'t be read.</div>'
  )
  assert.equal(scene.fragments.some(fragment => fragment.key === 'sprint-line'), false)
})

test('a board notice sits at the first row and a skipped note one row under the last wave', () => {
  const view = viewWith(draft => {
    draft.board.counts = ''
    draft.board.notice = { text: 'No pieces in the sprint file yet.', tone: 'quiet' }
    draft.board.skipped = { text: "1 piece can't be read.", tone: 'warn' }
  })
  const scene = sceneOf(view, true)
  assert.ok(htmlOf(scene, 'board-title').endsWith('Sprint board</span></div>'))
  assert.equal(topOf(htmlOf(scene, 'board-notice')), 764)
  assert.equal(topOf(htmlOf(scene, 'board-skipped')), 988)
  assert.ok(htmlOf(scene, 'board-skipped').includes('color: #E3A23B'))
})

test('a second child under Worker-1 grows its card upward by 52, and Worker-2, Worker-3, the line and the panel stay', () => {
  const view = viewWith(draft => {
    sessionOf(draft, 'Worker-1').subagents.push({ id: 'c2', type: 'Explore', model: 'Haiku', line: 'Every caller', age: '1 min' })
  })
  const before = sceneOf(MOCK_VIEW, true)
  const after = sceneOf(view, true)
  const moved = (key, measure = topOf) => measure(htmlOf(after, key)) - measure(htmlOf(before, key))
  assert.equal(moved('card-Worker-1'), -52)
  assert.equal(moved('row-Worker-1'), -52)
  assert.equal(moved('workers-label'), -52)
  assert.equal(moved('card-Worker-1', heightOf), 52)
  assert.equal(topOf(htmlOf(after, 'child-Worker-1-c2')), topOf(htmlOf(after, 'child-Worker-1-c1')) + 52)
  for (const key of ['card-Worker-2', 'card-Worker-3', 'node-Adviser', 'node-Reviewer', 'dot-Worker-3-out', 'legend', 'board-title']) assert.equal(moved(key), 0, key)
  assert.equal(after.height, before.height)
})

test('a third child under Worker-1 moves the line and every node on it down by 52, so the middle stays straight', () => {
  const view = viewWith(draft => {
    sessionOf(draft, 'Worker-1').subagents.push({ id: 'c2', type: 'Explore', model: 'Haiku', line: 'Every caller', age: '1 min' }, { id: 'c3', type: 'Explore', model: 'Haiku', line: 'Every test', age: '1 min' })
  })
  const scene = sceneOf(view, true)
  for (const key of ['node-Orchestrator', 'node-Adviser', 'node-Reviewer', 'card-Worker-2']) assert.equal(topOf(htmlOf(scene, key)), 450, key)
  assert.equal(topOf(htmlOf(scene, 'card-Worker-1')), 206)
  assert.equal(topOf(htmlOf(scene, 'workers-label')), 180)
  assert.ok(htmlOf(scene, 'edge-Adviser-Worker-2').includes('<path d="M 4 4 H 108"></path>'))
  assert.ok(htmlOf(scene, 'edge-Worker-2-Reviewer').includes('<path d="M 4 4 H 108"></path>'))
})

test('Worker-2 sits on the line through the Adviser and the Reviewer, so both its edges run straight', () => {
  const scene = sceneOf(MOCK_VIEW, true)
  assert.equal(topOf(htmlOf(scene, 'card-Worker-2')), topOf(htmlOf(scene, 'node-Adviser')))
  assert.equal(topOf(htmlOf(scene, 'card-Worker-2')), topOf(htmlOf(scene, 'node-Reviewer')))
  assert.ok(htmlOf(scene, 'edge-Adviser-Worker-2').includes('height: 8px'))
  assert.ok(htmlOf(scene, 'edge-Adviser-Worker-2').includes('<path d="M 4 4 H 108"></path>'))
  assert.ok(htmlOf(scene, 'edge-Worker-2-Reviewer').includes('<path d="M 4 4 H 108"></path>'))
})

test('with no children Worker-1 and Worker-3 branch off the line symmetrically, 84 above and below it', () => {
  const view = viewWith(draft => {
    for (const session of draft.sessions) session.subagents = []
  })
  const scene = sceneOf(view, true)
  assert.equal(topOf(htmlOf(scene, 'row-Worker-1')), 398 - 84)
  assert.equal(topOf(htmlOf(scene, 'row-Worker-3')), 398 + 84)
  assert.equal(heightOf(htmlOf(scene, 'edge-Adviser-Worker-1')), heightOf(htmlOf(scene, 'edge-Adviser-Worker-3')))
  assert.equal(heightOf(htmlOf(scene, 'edge-Worker-1-Reviewer')), heightOf(htmlOf(scene, 'edge-Worker-3-Reviewer')))
})

test('two children under the Adviser stack 52 apart below it on one trunk', () => {
  const view = viewWith(draft => {
    sessionOf(draft, 'Adviser').subagents.push(
      { id: 'a1', type: 'plan-builder', model: 'Opus', line: 'Board page', age: '2 min' },
      { id: 'a2', type: 'Explore', model: 'Sonnet', line: 'Callers', age: '1 min' }
    )
  })
  const scene = sceneOf(view, true)
  const first = htmlOf(scene, 'child-Adviser-a1')
  const second = htmlOf(scene, 'child-Adviser-a2')
  assert.ok(first.includes('left: 448px; top: 486px'))
  assert.ok(second.includes('left: 448px; top: 538px'))
  assert.ok(htmlOf(scene, 'connector-Adviser-a1').includes('left: 420px; top: 458px'))
  assert.ok(htmlOf(scene, 'connector-Adviser-a2').includes('left: 420px; top: 458px'))
  assert.equal(heightOf(htmlOf(scene, 'connector-Adviser-a2')), 106)
})

test('a working subagent lights its line with a running light along the same path', () => {
  const view = viewWith(draft => {
    sessionOf(draft, 'Adviser').subagents.push({ id: 'a1', type: 'plan-builder', model: 'Opus', line: 'Board page', age: '2 min' })
  })
  const html = htmlOf(sceneOf(view, true), 'connector-Adviser-a1')
  const path = 'M 4 4 V 38 Q 4 50 16 50 H 28'
  assert.ok(html.includes(`<path d="${path}"></path><path class="working" pathLength="1" d="${path}"></path>`))
})

test('a running Reviewer lights only the line from the worker it is reviewing with, and a line into an idle session stays dark', () => {
  const view = viewWith(draft => {
    sessionOf(draft, 'Adviser').icon = 'running'
    sessionOf(draft, 'Reviewer').icon = 'running'
    draft.reviewing = ['Worker-3']
  })
  const scene = sceneOf(view, true)
  const lit = key => htmlOf(scene, key).includes('<path class="working" pathLength="1"')
  assert.equal(lit('edge-Orchestrator-Adviser'), true)
  assert.equal(lit('edge-Adviser-Worker-1'), true)
  assert.equal(lit('edge-Adviser-Worker-2'), false)
  assert.equal(lit('edge-Adviser-Worker-3'), false)
  assert.equal(lit('edge-Worker-3-Reviewer'), true)
  assert.equal(lit('edge-Worker-1-Reviewer'), false)
  assert.equal(lit('edge-Worker-2-Reviewer'), false)
  const idle = sceneOf(MOCK_VIEW, true)
  assert.equal(htmlOf(idle, 'edge-Orchestrator-Adviser').includes('class="working"'), false)
})

test('a running Reviewer with nobody in reviewing lights no line from a worker into it', () => {
  const view = viewWith(draft => {
    sessionOf(draft, 'Reviewer').icon = 'running'
  })
  const scene = sceneOf(view, true)
  for (const name of ['Worker-1', 'Worker-2', 'Worker-3']) assert.equal(htmlOf(scene, `edge-${name}-Reviewer`).includes('class="working"'), false, name)
})

test('a waiting Reviewer lights no line from a worker into it, even with a worker in reviewing', () => {
  const view = viewWith(draft => {
    draft.reviewing = ['Worker-3']
  })
  const scene = sceneOf(view, true)
  for (const name of ['Worker-1', 'Worker-2', 'Worker-3']) assert.equal(htmlOf(scene, `edge-${name}-Reviewer`).includes('class="working"'), false, name)
})

test('activity sits right of the sprint board: each working session with its step, task and subagents, then recent', () => {
  const view = viewWith(draft => {
    draft.activity = [
      { name: 'Worker-2', step: 'Run the checks', task: 'Overview <module>', age: 'now', subagents: [{ id: 'x1', type: 'builder', model: 'Sonnet', line: 'Overview module', age: '3 min' }] },
      { name: 'Worker-3', step: 'thinking', task: 'Sign-up flow', age: '2 min', subagents: [] }
    ]
    draft.recent = [{ who: 'Reviewer', what: 'Merged #12', age: '5 min' }]
    draft.board.waves = []
  })
  const scene = sceneOf(view, true)
  assert.ok(htmlOf(scene, 'activity-title').includes('left: 704px; top: 692px'))
  assert.ok(htmlOf(scene, 'activity-Worker-2').includes('top: 728px'))
  assert.ok(htmlOf(scene, 'activity-Worker-2').includes('Worker-2</b>'))
  assert.ok(htmlOf(scene, 'activity-Worker-2').includes('Run the checks'))
  assert.ok(htmlOf(scene, 'activity-Worker-2-task').includes('Overview &lt;module&gt;'))
  assert.ok(htmlOf(scene, 'activity-Worker-2-x1').includes('top: 776px'))
  assert.ok(htmlOf(scene, 'activity-Worker-2-x1').includes('builder</b> <span style="color: #8E949D">Sonnet · Overview module'))
  assert.ok(htmlOf(scene, 'activity-Worker-3').includes('top: 816px'))
  assert.ok(htmlOf(scene, 'recent-title').includes('top: 888px'))
  assert.ok(htmlOf(scene, 'recent-0').includes('top: 924px'))
  assert.equal(scene.height, 1028)
  assert.ok(htmlOf(scene, 'recent-0').includes('Reviewer</b> Merged #12'))
})

test('with nobody working the activity says so, and with no activity and no recent there is no panel', () => {
  const quiet = sceneOf(viewWith(draft => {
    draft.activity = []
    draft.recent = [{ who: 'Reviewer', what: 'Merged #12', age: '5 min' }]
  }), true)
  assert.ok(htmlOf(quiet, 'activity-none').includes('Nobody is working right now.'))
  const empty = sceneOf(viewWith(draft => {
    draft.activity = []
    draft.recent = []
  }), true)
  assert.equal(empty.fragments.some(fragment => fragment.key.startsWith('activity') || fragment.key.startsWith('recent')), false)
})

test('a task holding markup is escaped', () => {
  const view = viewWith(draft => {
    sessionOf(draft, 'Worker-3').line = '<b>bold</b> & "quoted"'
  })
  const html = htmlOf(sceneOf(view, true), 'row-Worker-3')
  assert.ok(html.includes('&lt;b&gt;bold&lt;/b&gt; &amp; &quot;quoted&quot;'))
  assert.equal(html.includes('<b>bold'), false)
})

test('with the stream down the header shows a grey dot and offline in place of live', () => {
  const html = htmlOf(sceneOf(MOCK_VIEW, false), 'header')
  assert.ok(html.endsWith('background: #8E949D; vertical-align: 1px"></span>&nbsp;<span style="color: #8E949D">offline</span></div>'))
  assert.equal(html.includes('live'), false)
})

test('a third wave stacks under the second on the same left edge and keeps the canvas width', () => {
  const view = viewWith(draft => {
    draft.board.waves.push({ title: 'Wave 3', pieces: [{ name: 'Later', icon: 'waiting', nameTone: 'bright', status: 'waiting · #1' }] })
  })
  const scene = sceneOf(view, true)
  assert.ok(htmlOf(scene, 'wave-2').includes('left: 72px; top: 1008px; width: 560px'))
  assert.equal(topOf(htmlOf(scene, 'piece-2-0')), 1044)
  assert.equal(scene.width, 1440)
})

test('the top nodes are 232 by 64 and the worker cards 280 wide, at their 1440 places', () => {
  const scene = sceneOf(MOCK_VIEW, true)
  assert.ok(htmlOf(scene, 'node-Orchestrator').includes('left: 88px; top: 398px; width: 232px; height: 64px'))
  assert.ok(htmlOf(scene, 'node-Adviser').includes('left: 400px; top: 398px; width: 232px; height: 64px'))
  assert.ok(htmlOf(scene, 'card-Worker-2').includes('left: 736px; top: 398px; width: 280px; height: 64px'))
  assert.ok(htmlOf(scene, 'node-Reviewer').includes('left: 1120px; top: 398px; width: 232px; height: 64px'))
})

test('each worker is its own card, 20 apart, under the Workers label, with no shared box or dividers', () => {
  const scene = sceneOf(MOCK_VIEW, true)
  const bottomOf = key => topOf(htmlOf(scene, key)) + heightOf(htmlOf(scene, key))
  assert.equal(topOf(htmlOf(scene, 'card-Worker-2')), bottomOf('card-Worker-1') + 20)
  assert.equal(topOf(htmlOf(scene, 'card-Worker-3')), bottomOf('card-Worker-2') + 20)
  assert.ok(htmlOf(scene, 'card-Worker-3').includes('background: #16181C; border: 1px solid #2A2D33; border-radius: 10px'))
  assert.ok(htmlOf(scene, 'workers-label').endsWith('>Workers</div>'))
  assert.ok(topOf(htmlOf(scene, 'workers-label')) < topOf(htmlOf(scene, 'card-Worker-1')))
  assert.equal(scene.fragments.some(({ key }) => key === 'group' || key === 'tab' || key.startsWith('divider-')), false)
})

test('one and six workers place their rows without overlap', () => {
  for (const count of [1, 6]) {
    const names = Array.from({ length: count }, (_, index) => `Worker-${index + 1}`)
    const withChild = count === 6 ? ['Worker-1', 'Worker-4'] : ['Worker-1']
    const view = viewWith(draft => {
      draft.workers = names
      draft.sessions = [
        ...draft.sessions.filter(session => !session.name.startsWith('Worker-')),
        ...names.map(name => ({
          name,
          icon: 'waiting',
          age: '—',
          ageTone: 'quiet',
          line: 'not running',
          tokens: '',
          subagents: withChild.includes(name) ? [{ id: `${name}-1`, type: 'builder', model: 'Haiku', line: 'Login page · slice B', age: '4 min' }] : []
        }))
      ]
    })
    const scene = sceneOf(view, true)
    const cards = scene.fragments.filter(fragment => fragment.key.startsWith('card-'))
    const legendTop = topOf(htmlOf(scene, 'legend'))
    assert.equal(cards.length, count)
    cards.forEach((card, index) => {
      assert.ok(topOf(card.html) + heightOf(card.html) < legendTop, card.key)
      if (index === 0) return
      const previous = cards[index - 1]
      assert.ok(topOf(card.html) >= topOf(previous.html) + heightOf(previous.html) + 20, card.key)
    })
  }
})

test('a node shows its context tokens on its second line under its age, and nothing when it has none', () => {
  const scene = sceneOf(MOCK_VIEW, true)
  assert.ok(htmlOf(scene, 'node-Orchestrator').includes('Orchestrator</b><br><span style="float: right; margin-left: 8px; font-size: 13px; color: #8E949D">182k / 1M</span><span class="cut"'))
  assert.ok(htmlOf(scene, 'row-Worker-2').includes('Worker-2</b><br><span style="float: right; margin-left: 8px; font-size: 13px; color: #8E949D">58k / 200k</span><span class="cut"'))
  assert.ok(htmlOf(scene, 'row-Worker-3').includes('Worker-3</b><br><span class="cut"'))
})

test('the header has no limits', () => {
  const text = htmlOf(sceneOf(MOCK_VIEW, true), 'header')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/ +/g, ' ')
    .trim()
  assert.equal(text, 'Slot free · Queue empty · Mon 7 Dec, 14:49 live')
})

test('a flow lights the line from the Orchestrator to the Adviser once, keyed by its message', () => {
  const html = htmlOf(sceneOf(MOCK_VIEW, true), 'flow-mxcwtd2w')
  assert.match(html, /^<svg data-key="flow-mxcwtd2w" aria-hidden="true" class="flow" /)
  assert.ok(html.includes('left: 316px; top: 426px; width: 88px; height: 8px;'))
  assert.ok(html.includes('<path pathLength="1" d="M 4 4 H 84"></path>'))
})

test('a flow from the Adviser lights the line from the Adviser end, and no flow lights nothing', () => {
  const back = viewWith(draft => {
    draft.flow = { from: 'Adviser', to: 'Orchestrator', id: 'b1' }
  })
  const html = htmlOf(sceneOf(back, true), 'flow-b1')
  assert.ok(html.includes('left: 316px; top: 426px; width: 88px; height: 8px;'))
  assert.ok(html.includes('<path pathLength="1" d="M 84 4 H 4"></path>'))
  const none = sceneOf(viewWith(draft => { draft.flow = null }), true)
  assert.equal(none.fragments.some(fragment => fragment.key.startsWith('flow-')), false)
})

test('the header ends at the panel edge, 1400, and starts clear of the title', () => {
  const html = htmlOf(sceneOf(MOCK_VIEW, true), 'header')
  assert.ok(html.includes('left: 240px; top: 34px; width: 1160px;'))
})

const BACKGROUND_CHILD = { id: 'm1', type: 'monitor', model: '', line: 'npm run dev', age: '4 min', icon: 'background' }
const BLUE_DOT_12 = '<svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" style="flex: none"><circle cx="8" cy="8" r="6" fill="#3B78FF"></circle></svg>'

test('a background child draws a solid blue dot, and its card leaves out the model span', () => {
  const view = viewWith(draft => {
    sessionOf(draft, 'Adviser').subagents.push(BACKGROUND_CHILD)
  })
  const html = plain(htmlOf(sceneOf(view, true), 'child-Adviser-m1'))

  assert.ok(html.includes(BLUE_DOT_12))
  assert.ok(html.includes('<b style="font-weight: 600; color: #ECEDEF">monitor</b><br>'))
  assert.equal(html.includes('<span style="color: #8E949D"></span>'), false)
  assert.ok(html.includes('<span style="color: #8E949D">npm run dev</span>'))
  assert.equal(html.includes('stroke="#E3A23B"'), false)
})

test('a monitor in the activity starts with its blue dot at 10 px and leaves out its model and the dot separator', () => {
  const view = viewWith(draft => {
    draft.activity = [{ name: 'Worker-3', step: 'monitoring', task: 'Search box', age: '2 min', subagents: [BACKGROUND_CHILD] }]
  })
  const html = htmlOf(sceneOf(view, true), 'activity-Worker-3-m1')

  assert.ok(
    html.includes(
      '<span class="cut"><svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true" style="flex: none"><circle cx="8" cy="8" r="6" fill="#3B78FF"></circle></svg> <b style="font-weight: 600; color: #C9CDD3">monitor</b> <span style="color: #8E949D">npm run dev</span></span>',
    ),
  )
  assert.equal(html.includes(' · '), false)
})

test('a session showing background work draws the blue dot, and no edge lights for it unless it is running', () => {
  const lit = icon => htmlOf(sceneOf(viewWith(draft => { sessionOf(draft, 'Worker-3').icon = icon }), true), 'edge-Adviser-Worker-3').includes('class="working"')
  const scene = sceneOf(viewWith(draft => { sessionOf(draft, 'Worker-3').icon = 'background' }), true)

  assert.ok(htmlOf(scene, 'row-Worker-3').includes(BLUE_DOT_12.replace('width="12" height="12"', 'width="16" height="16"')))
  assert.equal(lit('running'), true)
  assert.equal(lit('background'), false)
})

test('the legend ends with a Background entry after Silent, drawn with the blue dot', () => {
  const html = htmlOf(sceneOf(MOCK_VIEW, true), 'legend')

  assert.ok(html.endsWith(`Silent</span><span style="display: inline-flex; align-items: center; gap: 6px">${BLUE_DOT_12}Background</span></div>`))
})
