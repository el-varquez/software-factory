import type { EngineInterface } from 'claude-code'

export type Factory = { dir: string; lanes: string[]; repos: string[]; port: number }

const DEFAULT_PORT = 4317

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function lanesOf(config: unknown): string[] | null {
  const workers = isRecord(config) ? config.workers : undefined
  return isTextList(workers) ? ['Orchestrator', 'Adviser', ...workers, 'Reviewer'] : null
}

function boardOf(config: unknown): Record<string, unknown> {
  return isRecord(config) && isRecord(config.board) ? config.board : {}
}

export function factoryOf(dir: string, text: string): Factory | null {
  const config = parsed(text)
  const lanes = lanesOf(config)
  if (lanes === null) return null
  const board = boardOf(config)
  return {
    dir,
    lanes,
    repos: isTextList(board.repos) ? board.repos : [],
    port: typeof board.port === 'number' ? board.port : DEFAULT_PORT,
  }
}

export async function readFactory($: EngineInterface): Promise<Factory | null> {
  try {
    const dir = await $.env.get('FACTORY_DIR')
    if (!dir) return null
    return factoryOf(dir, await $.fs.read(`${dir}/config.json`))
  } catch {
    return null
  }
}
