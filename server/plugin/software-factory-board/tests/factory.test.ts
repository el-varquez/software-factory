import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'

import { factoryOf, readFactory } from '../hooks/factory'

const DIR = 'C:/work/projects/.factory'
const CONFIG = '{"workers":["Worker-1"],"board":{"port":4400,"repos":["acme/web"]}}'
const FACTORY = { dir: DIR, lanes: ['Orchestrator', 'Adviser', 'Worker-1', 'Reviewer'], repos: ['acme/web'], port: 4400 }

const engineWith = (env: Record<string, string>, read: (path: string) => Promise<string>) =>
  ({ env: { get: async (name: string) => env[name] }, fs: { read } }) as unknown as EngineInterface

test('factoryOf reads lanes, repos and port', async () => {
  expect(factoryOf(DIR, CONFIG)).toEqual(FACTORY)
})

test('factoryOf defaults to no repos and port 4317', async () => {
  expect(factoryOf(DIR, '{"workers":["Worker-1"]}')).toEqual({ dir: DIR, lanes: ['Orchestrator', 'Adviser', 'Worker-1', 'Reviewer'], repos: [], port: 4317 })
})

test('factoryOf is null for text that is not a config', async () => {
  for (const text of ['nope', '{}', '{"workers":[1]}']) {
    expect(factoryOf(DIR, text)).toBe(null)
  }
})

test('readFactory is null without FACTORY_DIR', async () => {
  expect(await readFactory(engineWith({}, async () => CONFIG))).toBe(null)
})

test('readFactory reads the config in FACTORY_DIR', async () => {
  const reads: string[] = []
  const engine = engineWith({ FACTORY_DIR: DIR }, async path => {
    reads.push(path)
    return CONFIG
  })
  expect(await readFactory(engine)).toEqual(FACTORY)
  expect(reads).toEqual(['C:/work/projects/.factory/config.json'])
})

test("readFactory is null when the config can't be read", async () => {
  const engine = engineWith({ FACTORY_DIR: DIR }, async () => {
    throw new Error('ENOENT')
  })
  expect(await readFactory(engine)).toBe(null)
})
