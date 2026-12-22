import type { Piece, PieceView, PrRef, SprintFile } from '../types'

type Loose = Record<string, unknown>
type LaneBranch = { name: string; branch: string }
type PullRequests = { open: PrRef[]; merged: PrRef[] }
type Derived = Pick<PieceView, 'state' | 'status'>

const MERGED_LIMIT = '50'

export const sprintFile = (dir: string) => `${dir}/sprint.json`

export const mergedArgs = (repo: string) => ['pr', 'list', '--repo', repo, '--state', 'merged', '--limit', MERGED_LIMIT, '--json', 'number,title,mergedAt,headRefName']

const isRecord = (value: unknown): value is Loose => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1
const isDate = (value: unknown): value is string => isText(value) && Number.isFinite(Date.parse(value))

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function targetOf(item: Loose): { branch: string } | { release: number | null } | null {
  if (('branch' in item) === ('release' in item)) return null
  if ('branch' in item) return isText(item.branch) && item.branch !== '' ? { branch: item.branch } : null
  return item.release === null || isCount(item.release) ? { release: item.release } : null
}

function pieceOf(item: unknown): Piece[] {
  if (!isRecord(item) || !isText(item.name) || !isCount(item.wave) || !isText(item.repo)) return []
  if (item.published != null && !isDate(item.published)) return []
  const target = targetOf(item)
  return target ? [{ name: item.name, wave: item.wave, repo: item.repo, ...target, published: isDate(item.published) ? item.published : null }] : []
}

export function sprintFileOf(text: string | undefined): SprintFile {
  if (text === undefined) return { kind: 'missing' }
  const file = parsed(text)
  if (!isRecord(file) || !isText(file.name) || !Array.isArray(file.pieces)) return { kind: 'unreadable' }
  const pieces = file.pieces.flatMap(pieceOf)
  return { kind: 'read', name: file.name, pieces, skipped: file.pieces.length - pieces.length }
}

export const isOnGitHub = (repo: string) => repo.includes('/')
const onBranch = (repo: string, branch: string) => (pr: PrRef) => pr.repo === repo && pr.branch === branch
const numbered = (repo: string, number: number) => (pr: PrRef) => pr.repo === repo && pr.number === number

const waitingOf = (piece: Piece, github: PullRequests | null): Derived => ({
  state: 'waiting',
  status: github === null && isOnGitHub(piece.repo) ? 'checking GitHub' : 'waiting',
})

function releaseOf(piece: Piece, release: number | null, github: PullRequests | null): Derived {
  if (release === null || github === null) return waitingOf(piece, github)
  if (github.merged.some(numbered(piece.repo, release))) return { state: 'done', status: `merged #${release}` }
  if (github.open.some(numbered(piece.repo, release))) return { state: 'waiting', status: `waiting · #${release}` }
  return waitingOf(piece, github)
}

function branchOf(piece: Piece, branch: string, lanes: LaneBranch[], github: PullRequests | null): Derived {
  const merged = github?.merged.find(onBranch(piece.repo, branch))
  if (merged) return { state: 'done', status: `merged #${merged.number}` }
  const open = github?.open.find(onBranch(piece.repo, branch))
  if (open) return { state: 'review', status: `in review #${open.number}` }
  const lane = lanes.find(each => each.branch === branch)
  if (lane) return { state: 'building', status: `${lane.name} · building` }
  return waitingOf(piece, github)
}

function derivedOf(piece: Piece, lanes: LaneBranch[], github: PullRequests | null): Derived {
  if (piece.published) return { state: 'done', status: 'published' }
  if ('release' in piece) return releaseOf(piece, piece.release, github)
  return branchOf(piece, piece.branch, lanes, github)
}

export function pieceViewsOf(pieces: Piece[], lanes: LaneBranch[], github: PullRequests | null): PieceView[] {
  return pieces.map(piece => ({ name: piece.name, wave: piece.wave, ...derivedOf(piece, lanes, github) }))
}

export function countsOf(views: PieceView[]) {
  const count = (...states: PieceView['state'][]) => views.filter(view => states.includes(view.state)).length
  return { done: count('done'), building: count('building', 'review'), waiting: count('waiting'), total: views.length }
}
