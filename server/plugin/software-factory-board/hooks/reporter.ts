import type { EngineInterface, On } from 'claude-code'

import type { Lane, LaneName } from '../types'
import { TASK_STOP_TOOL, backgroundTaskOf, endedTaskId, finishedStep, isRefused, stoppedTaskId, withoutTask } from './background'
import type { Factory } from './factory'
import { readFactory } from './factory'
import { asksQuestion, branchIn, briefOf, clip, firstLine, isLane, laneAddressed, laneFile, prIn, readLane, readRegistry } from './lanes'
import { runningSubagents } from './subagents'

const NAME_TTL_MS = 30_000

type Me = { factory: Factory | null; id: string; name: LaneName | null; checkedAt: number; awaitsReply: boolean }
let me: Me | null = null
let lane: Lane | null = null

async function laneNameOf($: EngineInterface, lanes: readonly string[], id: string, previous: LaneName | null): Promise<LaneName | null> {
  const registered = (await readRegistry($)).find(r => r.sessionId === id)?.name
  const candidates = [registered, previous, await $.env.get('FACTORY_LANE')]
  return candidates.find((name): name is LaneName => isLane(name, lanes)) ?? null
}

async function whoAmI($: EngineInterface): Promise<Me> {
  const now = await $.clock.now()
  if (me && now - me.checkedAt < NAME_TTL_MS) return me
  const factory = await readFactory($)
  const id = me?.id ?? (await $.session.id())
  const name = factory ? await laneNameOf($, factory.lanes, id, me?.name ?? null) : me?.name ?? null
  me = { factory, id, name, checkedAt: now, awaitsReply: me?.awaitsReply ?? false }
  return me
}

const blankLane = (name: LaneName): Lane => ({ name, state: 'idle', task: '', now: '', branch: '', pr: null, prRepo: null, ctx: null, lastSeen: 0 })

async function laneOfThisSession($: EngineInterface, dir: string, name: LaneName, sessionId: string): Promise<Lane> {
  const saved = await readLane($, dir, name)
  return saved?.sessionId === sessionId ? saved : { ...blankLane(name), sessionId }
}

async function report($: EngineInterface, change: Partial<Lane> | ((current: Lane) => Partial<Lane>)) {
  const self = await whoAmI($)
  if (!self.factory || !self.name) return
  if (!lane || lane.name !== self.name) lane = await laneOfThisSession($, self.factory.dir, self.name, self.id)
  lane = { ...lane, ...(typeof change === 'function' ? change(lane) : change), lastSeen: await $.clock.now() }
  await $.fs.write(laneFile(self.factory.dir, self.name), JSON.stringify(lane))
}

const isShellCall = (e: { tool: string }) => e.tool === 'Bash' || e.tool === 'PowerShell'

const commandOf = (e: { [k: string]: unknown }) => (typeof e.command === 'string' ? e.command : '')

function stepOf(e: { tool: string; [k: string]: unknown }): string {
  const text = (k: string) => (typeof e[k] === 'string' ? (e[k] as string) : '')
  const file = text('file_path').split(/[\\/]/).pop()
  if (isShellCall(e)) return clip(text('description') || firstLine(text('command')), 60)
  if (file) return `${e.tool.toLowerCase()} ${file}`
  if (e.tool === 'SendMessage') return `message ${text('to')}`
  return e.tool
}

const PERSON_ORIGINS = new Set(['composer', 'bridge'])

const isFromThePerson = (prompt: { origin: { kind: string } }) => PERSON_ORIGINS.has(prompt.origin.kind)

function quietly($: EngineInterface, work: () => Promise<void>) {
  return work().catch(err => $.ui.log(`software-factory-board reporter: ${String(err)}`))
}

async function contextNow($: EngineInterface): Promise<Partial<Lane>> {
  const { context } = await $.session.usage()
  return { ctx: context.percent ?? null, tokens: context.tokens ?? null, window: context.window ?? null }
}

const subagentsNow = async ($: EngineInterface): Promise<Partial<Lane>> => ({ subagents: runningSubagents(await $.agent.list()) })

const subagentsIfReadable = ($: EngineInterface): Promise<Partial<Lane>> => subagentsNow($).catch(() => ({}))

async function removeTask($: EngineInterface, id: string) {
  await report($, current => ({ background: withoutTask(current.background, id) }))
}

async function endTaskOf($: EngineInterface, notification: string) {
  const id = endedTaskId(notification)
  if (id) await removeTask($, id)
}

async function trackBackgroundCall($: EngineInterface, e: { tool: string; [k: string]: unknown }, result: unknown) {
  const task = backgroundTaskOf(e.tool, e, result, await $.clock.now())
  if (task) await report($, current => ({ background: [...(current.background ?? []), task] }))
  if (e.tool === TASK_STOP_TOOL) {
    const id = stoppedTaskId(e)
    if (id) await removeTask($, id)
  }
}

export async function reportSessionStart($: EngineInterface) {
  await quietly($, () => report($, {}))
}

export function registerReporter(on: On) {
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) await quietly($, () => report($, { state: 'busy', now: 'thinking' }))
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId === undefined) {
      await quietly($, async () => {
        const self = await whoAmI($)
        const context = await contextNow($)
        const subagents = await subagentsIfReadable($)
        await report($, current => ({ state: self.awaitsReply ? 'waiting' : 'idle', now: e.isAborted ? 'interrupted' : finishedStep(current.background), ...context, ...subagents }))
      })
    } else {
      await quietly($, async () => report($, await subagentsNow($)))
    }
    return done
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    await quietly($, async () => report($, await subagentsNow($)))
    return started
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId === undefined) await quietly($, () => report($, { state: 'busy', now: stepOf(e) }))
    const ran = await next(e)
    if (e.agentId === undefined && isShellCall(e)) {
      await quietly($, async () => {
        const command = commandOf(e)
        const branch = branchIn(command)
        const pr = prIn(JSON.stringify(ran.result ?? ''))
        if (branch || pr) await report($, { ...(branch ? { branch } : {}), ...(pr ? { pr: pr.number, prRepo: pr.repo } : {}) })
      })
    }
    if (!isRefused(ran)) await quietly($, () => trackBackgroundCall($, e, ran.result))
    return ran
  })

  on('prompt.submit', async ($, e, next) => {
    if (!e.command) await quietly($, () => report($, isFromThePerson(e) ? { task: clip(firstLine(e.text)), state: 'busy' } : { state: 'busy' }))
    if (e.origin.kind === 'task-notification') await quietly($, () => endTaskOf($, e.text))
    return next(e)
  })

  on('prompt.attachment', { type: 'queued_command' }, async ($, e, next) => {
    await quietly($, () => endTaskOf($, e.text))
    return next(e)
  })

  on('session.receive', async ($, e, next) => {
    await quietly($, async () => {
      const self = await whoAmI($)
      self.awaitsReply = false
      const brief = briefOf(e.text)
      if (brief) await report($, { task: brief, pr: null, prRepo: null, branch: '' })
    })
    return next(e)
  })

  on('session.send', async ($, e, next) => {
    await quietly($, async () => {
      const self = await whoAmI($)
      self.awaitsReply = asksQuestion(e.text)
      const named = e.text.match(/PR #(\d+)/)?.[1]
      const pr = named ? Number(named) : null
      if (pr) await report($, current => (current.pr === pr ? { pr } : { pr, prRepo: null }))
      const to = e.agentId === undefined && self.factory ? await laneAddressed($, self.factory.lanes, e.to) : null
      if (to) await report($, { sent: { to, at: await $.clock.now() } })
    })
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await quietly($, async () => report($, await contextNow($)))
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    await quietly($, () => report($, { state: 'idle', now: 'session ended', subagents: [], background: [] }))
    return next(e)
  })
}
