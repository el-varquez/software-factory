import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { laneNamesOf, sessionSettingsOf } from '../../src/config/lanes.js';

let projectsFolder;

before(async () => {
  projectsFolder = await mkdtemp(path.join(os.tmpdir(), 'factory-test-'));
});

after(async () => {
  await rm(projectsFolder, { recursive: true, force: true });
});

test('laneNamesOf puts the roles around the workers', () => {
  const config = defaultConfigOf({ projectsFolder, userName: 'Ana', workers: ['W1', 'W2'] });
  assert.deepEqual(laneNamesOf(config), ['Orchestrator', 'Adviser', 'W1', 'W2', 'Reviewer']);
});

test('sessionSettingsOf maps roles and workers', () => {
  const config = defaultConfigOf({ projectsFolder, userName: 'Ana', workers: ['W1', 'W2'] });
  config.models.sessions.workers = { model: 'haiku', effort: 'low' };
  assert.deepEqual(sessionSettingsOf(config, 'Orchestrator'), { model: 'sonnet', effort: 'medium' });
  assert.deepEqual(sessionSettingsOf(config, 'W1'), { model: 'haiku', effort: 'low' });
  assert.deepEqual(sessionSettingsOf(config, 'Reviewer'), { model: 'opus', effort: 'medium' });
});
