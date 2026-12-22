import { expect, test } from 'claude-code/testing'

import type { Piece, PrRef } from '../types'
import { countsOf, mergedArgs, pieceViewsOf, sprintFile, sprintFileOf } from '../hooks/sprint'

const WEB = 'acme/web'
const API = 'acme/api'
const RELEASE_BRANCH = 'release-please--branches--main'

const SEED = {
  name: 'Example sprint',
  pieces: [
    { name: 'Login mockup', wave: 1, repo: 'prototype', branch: 'feat/login-mockup', published: '2026-12-07' },
    { name: 'Login page', wave: 1, repo: WEB, branch: 'feat/login-page' },
    { name: 'Search', wave: 1, repo: API, branch: 'feat/search' },
    { name: 'Profile page', wave: 2, repo: WEB, branch: 'feat/profile-page' },
    { name: 'Settings page', wave: 2, repo: WEB, branch: 'feat/settings-page' },
    { name: 'Password reset', wave: 2, repo: WEB, branch: 'feat/password-reset' },
    { name: 'Sign-up page', wave: 3, repo: WEB, branch: 'feat/signup-page' },
    { name: 'Search results', wave: 3, repo: WEB, branch: 'feat/search-results' },
    { name: 'Release 0.6.0', wave: 4, repo: WEB, release: 113 },
  ],
}

const LANES_NOW = [
  { name: 'Orchestrator', branch: '' },
  { name: 'Adviser', branch: '' },
  { name: 'Worker-1', branch: 'feat/signup-page' },
  { name: 'Worker-2', branch: '' },
  { name: 'Worker-3', branch: 'feat/search-results' },
  { name: 'Reviewer', branch: '' },
]

const pr = (repo: string, number: number, branch: string): PrRef => ({ repo, number, branch })

const GITHUB_NOW = {
  open: [pr(WEB, 113, RELEASE_BRANCH), pr(WEB, 117, 'feat/search-results')],
  merged: [
    pr(WEB, 116, 'feat/password-reset'),
    pr(WEB, 115, 'feat/settings-page'),
    pr(WEB, 114, 'feat/profile-page'),
    pr(WEB, 112, 'feat/login-page'),
    pr(WEB, 111, RELEASE_BRANCH),
    pr(WEB, 107, RELEASE_BRANCH),
    pr(API, 46, 'feat/search'),
  ],
}

const NONE = { open: [], merged: [] }
const piece = (fields: Partial<Piece> & Record<string, unknown> = {}) => ({ name: 'Login page', wave: 2, repo: WEB, branch: 'feat/login-page', ...fields }) as Piece
const release = (number: number | null) => ({ name: 'Release 0.6.0', wave: 4, repo: WEB, release: number, published: null }) as Piece
const viewOf = (one: Piece, lanes: { name: string; branch: string }[], github: { open: PrRef[]; merged: PrRef[] } | null) => {
  const [view] = pieceViewsOf([one], lanes, github)
  return `${view?.state} · ${view?.status}`
}

test('the sprint file is sprint.json in the factory folder, and the merged read asks for 50 with each branch', async () => {
  expect(sprintFile('C:/work/projects/.factory')).toBe('C:/work/projects/.factory/sprint.json')
  expect(mergedArgs(WEB)).toEqual(['pr', 'list', '--repo', WEB, '--state', 'merged', '--limit', '50', '--json', 'number,title,mergedAt,headRefName'])
})

test('sprintFileOf: missing, unreadable, or read with the good pieces and how many were skipped', async () => {
  expect(sprintFileOf(undefined)).toEqual({ kind: 'missing' })
  for (const text of ['{', '[]', 'null', '"Example sprint"', JSON.stringify({ pieces: [] }), JSON.stringify({ name: 7, pieces: [] }), JSON.stringify({ name: 'Example sprint', pieces: {} })]) {
    expect(sprintFileOf(text)).toEqual({ kind: 'unreadable' })
  }

  const bad = [
    { name: 'No wave', repo: WEB, branch: 'feat/a' },
    { name: 'Wave 0', wave: 0, repo: WEB, branch: 'feat/a' },
    { name: 'Wave 1.5', wave: 1.5, repo: WEB, branch: 'feat/a' },
    { name: 'No repo', wave: 1, branch: 'feat/a' },
    { wave: 1, repo: WEB, branch: 'feat/a' },
    { name: 'Neither', wave: 1, repo: WEB },
    { name: 'Both', wave: 1, repo: WEB, branch: 'feat/a', release: 113 },
    { name: 'Blank branch', wave: 1, repo: WEB, branch: '' },
    { name: 'Release text', wave: 1, repo: WEB, release: '113' },
    { name: 'Not a date', wave: 1, repo: 'prototype', branch: 'feat/login-mockup', published: 'soon' },
    'Search',
  ]
  const file = sprintFileOf(JSON.stringify({ ...SEED, extra: true, pieces: [...SEED.pieces.slice(0, 2), ...bad, { ...SEED.pieces[3], owner: 'Worker-1' }, { ...SEED.pieces[8], release: null }] }))

  expect(file).toEqual({
    kind: 'read',
    name: 'Example sprint',
    pieces: [
      { name: 'Login mockup', wave: 1, repo: 'prototype', branch: 'feat/login-mockup', published: '2026-12-07' },
      { name: 'Login page', wave: 1, repo: WEB, branch: 'feat/login-page', published: null },
      { name: 'Profile page', wave: 2, repo: WEB, branch: 'feat/profile-page', published: null },
      { name: 'Release 0.6.0', wave: 4, repo: WEB, release: null, published: null },
    ],
    skipped: bad.length,
  })
  expect(sprintFileOf(JSON.stringify(SEED))).toMatchObject({ kind: 'read', skipped: 0 })
})

test('pieceViewsOf: one case per rule, in the order the rules win', async () => {
  const worker = [{ name: 'Worker-1', branch: 'feat/login-page' }]

  expect(viewOf(piece({ repo: 'prototype', published: '2026-12-07' }), worker, NONE)).toBe('done · published')
  expect(viewOf(piece(), worker, { open: [pr(WEB, 118, 'feat/login-page')], merged: [pr(WEB, 115, 'feat/login-page')] })).toBe('done · merged #115')
  expect(viewOf(piece(), [], { open: [], merged: [pr(API, 50, 'feat/login-page')] })).toBe('waiting · waiting')
  expect(viewOf(piece(), worker, { open: [pr(WEB, 118, 'feat/login-page')], merged: [] })).toBe('review · in review #118')
  expect(viewOf(piece(), worker, { open: [pr(API, 118, 'feat/login-page')], merged: [] })).toBe('building · Worker-1 · building')
  expect(viewOf(piece(), [{ name: 'Worker-1', branch: 'feat/login-page' }, { name: 'Worker-3', branch: 'feat/login-page' }], NONE)).toBe('building · Worker-1 · building')
  expect(viewOf(piece(), [{ name: 'Worker-2', branch: '' }], NONE)).toBe('waiting · waiting')
})

test('a release piece goes by its number: merged is done, open is waiting, an older release is not done', async () => {
  const merged113 = { open: [], merged: [pr(WEB, 113, RELEASE_BRANCH)] }
  const open113 = { open: [pr(WEB, 113, RELEASE_BRANCH)], merged: [pr(WEB, 111, RELEASE_BRANCH)] }

  expect(viewOf(release(113), [], merged113)).toBe('done · merged #113')
  expect(viewOf(release(113), [], open113)).toBe('waiting · waiting · #113')
  expect(viewOf(release(113), [], { open: [], merged: [pr(WEB, 111, RELEASE_BRANCH)] })).toBe('waiting · waiting')
  expect(viewOf(release(null), [{ name: 'Worker-1', branch: RELEASE_BRANCH }], open113)).toBe('waiting · waiting')
})

test('before the first GitHub read a GitHub piece is checking GitHub, a local one waiting, and a lane still names its branch', async () => {
  expect(viewOf(piece(), [], null)).toBe('waiting · checking GitHub')
  expect(viewOf(release(113), [], null)).toBe('waiting · checking GitHub')
  expect(viewOf(piece({ repo: 'prototype' }), [], null)).toBe('waiting · waiting')
  expect(viewOf(piece(), [{ name: 'Worker-3', branch: 'feat/login-page' }], null)).toBe('building · Worker-3 · building')
})

test('a whole sprint at one moment: 6 done, 2 building or in review, the release waiting; 6, 2, 1 of 9', async () => {
  const file = sprintFileOf(JSON.stringify(SEED))
  if (file.kind !== 'read') throw new Error('the seed does not read')

  const views = pieceViewsOf(file.pieces, LANES_NOW, GITHUB_NOW)

  expect(views.map(view => `${view.name} | w${view.wave} | ${view.state} | ${view.status}`)).toEqual([
    'Login mockup | w1 | done | published',
    'Login page | w1 | done | merged #112',
    'Search | w1 | done | merged #46',
    'Profile page | w2 | done | merged #114',
    'Settings page | w2 | done | merged #115',
    'Password reset | w2 | done | merged #116',
    'Sign-up page | w3 | building | Worker-1 · building',
    'Search results | w3 | review | in review #117',
    'Release 0.6.0 | w4 | waiting | waiting · #113',
  ])
  expect(countsOf(views)).toEqual({ done: 6, building: 2, waiting: 1, total: 9 })
})
