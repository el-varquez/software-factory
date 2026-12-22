export type LaneName = string

export type Subagent = { id: string; type: string; model: string | null; what: string; startedAt: number }

export type BackgroundTask = { id: string; kind: 'monitor' | 'shell' | 'workflow'; what: string; startedAt: number }

export type Lane = {
  name: LaneName
  state: 'busy' | 'idle' | 'waiting'
  task: string
  now: string
  branch: string
  pr: number | null
  prRepo?: string | null
  ctx: number | null
  tokens?: number | null
  window?: number | null
  lastSeen: number
  subagents?: Subagent[]
  background?: BackgroundTask[]
  sessionId?: string
  sent?: Sent
}

export type Sent = { to: LaneName; at: number }

export type Registered = {
  sessionId: string
  name: string
  status: string
  updatedAt: number
  socket?: string
}

export type PullRequest = { repo: string; number: number; title: string; branch: string; isDraft: boolean }

export type GitHub = { repos: string[]; prs: PullRequest[]; merged: PrRef[]; checkedAt: number }

export type RecentEvent = { at: number; lane: string; text: string }

export type Slot = { holder: string; what: string }

export type StatusFile =
  | { kind: 'missing' }
  | { kind: 'unreadable' }
  | { kind: 'read'; updatedAt: number; slot: Slot | null; queue: Slot[] }

export type Piece = { name: string; wave: number; repo: string; published: string | null } & ({ branch: string } | { release: number | null })

export type SprintFile = { kind: 'missing' } | { kind: 'unreadable' } | { kind: 'read'; name: string; pieces: Piece[]; skipped: number }

export type PrRef = { repo: string; number: number; branch: string }

export type PieceView = { name: string; wave: number; state: 'done' | 'review' | 'building' | 'waiting'; status: string }

export type Board = {
  laneNames: LaneName[] | null
  lanes: Lane[]
  registry: Registered[]
  github: GitHub | null
  status: StatusFile
  sprint: SprintFile
  ramMb: number | null
  recent: RecentEvent[]
  refreshedAt: number
}

declare module 'claude-code' {
  interface PluginState {
    'software-factory-board': { board: Board }
  }
}
