import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { laneNamesOf } from '../../src/config/lanes.js';
import { configTextOf, factoryDirOf } from '../../src/config/load.js';
import { factoryOf } from '../../plugin/software-factory-board/hooks/factory.ts';

const projectsFolder = path.join(os.tmpdir(), 'factory-contract');

const workersOf = count => Array.from({ length: count }, (_, index) => `Worker-${index + 1}`);

test('the plugin reads the same lanes as the config module', () => {
  for (const count of [1, 3, 6]) {
    const config = defaultConfigOf({ projectsFolder, userName: 'Ana', workers: workersOf(count) });
    config.board.repos = ['acme/web'];
    config.board.port = 4400;
    const factory = factoryOf(factoryDirOf(projectsFolder), configTextOf(config));
    assert.deepEqual(factory.lanes, laneNamesOf(config));
    assert.deepEqual(factory.repos, config.board.repos);
    assert.equal(factory.port, config.board.port);
  }
});
