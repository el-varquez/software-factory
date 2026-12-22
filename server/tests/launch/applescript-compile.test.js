import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { appleScriptLinesOf } from '../../src/launch/mac-terminal.js';
import { boardCommandOf, sessionsOf } from '../../src/launch/sessions.js';

const execFileAsync = promisify(execFile);
const SKIP = process.env.OSACOMPILE !== '1';
const cloneDir = path.join(import.meta.dirname, '..', '..', '..');
const projectsFolder = path.join(os.tmpdir(), "Ana's Projects");
const folders = [];

after(async () => {
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })));
});

function terminalScriptsOf(config) {
  return appleScriptLinesOf(sessionsOf(config), {
    projectsFolder: config.projectsFolder,
    board: boardCommandOf(config, cloneDir),
  });
}

test('each Terminal script compiles', { skip: SKIP }, async () => {
  const config = defaultConfigOf({ projectsFolder, userName: 'Ana' });
  assert.equal(sessionsOf(config).length, 6);
  const scripts = terminalScriptsOf(config);
  assert.equal(scripts.length, 7);

  const folder = await mkdtemp(path.join(os.tmpdir(), 'factory-osacompile-'));
  folders.push(folder);
  for (const [index, script] of scripts.entries()) {
    const file = path.join(folder, `${index + 1}.scpt`);
    await execFileAsync('osacompile', ['-o', file, '-e', script]);
    assert.ok((await stat(file)).isFile());
  }
});
