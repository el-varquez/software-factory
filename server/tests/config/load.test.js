import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { configPathOf, configTextOf, loadConfig } from '../../src/config/load.js';

let projectsFolder;

before(async () => {
  projectsFolder = await mkdtemp(path.join(os.tmpdir(), 'factory-test-'));
});

after(async () => {
  await rm(projectsFolder, { recursive: true, force: true });
});

async function writeConfigText(text) {
  await mkdir(path.dirname(configPathOf(projectsFolder)), { recursive: true });
  await writeFile(configPathOf(projectsFolder), text);
}

test('loadConfig tells missing, invalid and read apart', async () => {
  assert.deepEqual(await loadConfig(projectsFolder), { kind: 'missing' });

  await writeConfigText('{ "version": 2 }');
  const invalid = await loadConfig(projectsFolder);
  assert.equal(invalid.kind, 'invalid');
  assert.ok(invalid.errors.length > 0);

  const config = defaultConfigOf({ projectsFolder, userName: 'Ana' });
  await writeConfigText(configTextOf(config));
  assert.deepEqual(await loadConfig(projectsFolder), { kind: 'read', config });

  await writeConfigText('not json');
  assert.deepEqual(await loadConfig(projectsFolder), {
    kind: 'invalid',
    errors: ['config.json: not valid JSON'],
  });
});

test('configTextOf writes two-space JSON and a final newline', () => {
  const config = defaultConfigOf({ projectsFolder, userName: 'Ana' });
  const text = configTextOf(config);
  assert.equal(text, `${JSON.stringify(config, null, 2)}\n`);
  assert.equal(text.split('\n')[1], '  "version": 1,');
});
