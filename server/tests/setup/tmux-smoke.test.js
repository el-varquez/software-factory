import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createProcesses } from '../../src/setup/processes.js';
import { testEnvOf } from './fixtures/env.js';

const MAIN_PATH = path.join(import.meta.dirname, '..', '..', 'src', 'setup', 'main.js');
const SESSION = 'software-factory';
const TIMEOUT_MS = 60000;
const PANE_TITLES = ['Orchestrator', 'Adviser', 'Worker-1', 'Worker-2', 'Worker-3', 'Reviewer'];
const WINDOW_NAMES = ['sessions', 'board'];
const SKIP = process.env.TMUX_SMOKE !== '1';

const roots = [];

after(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

test('tmux holds the six session panes and the board window', { skip: SKIP }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ana-setup-'));
  roots.push(root);
  const projects = path.join(root, 'My Projects');
  await mkdir(projects);
  const socketFolder = await mkdtemp(path.join(os.tmpdir(), 'ft-'));
  roots.push(socketFolder);
  const { env } = await testEnvOf({
    root,
    programs: ['tmux'],
    vars: { TMUX_TMPDIR: socketFolder },
  });
  const tmux = createProcesses({ env, platform: process.platform });
  try {
    const setup = await setupOf(['--projects', projects, '--yes', '--user-name', 'Ana', '--launch', 'tmux'], { env, cwd: root });
    assert.equal(setup.code, 0, outputOf(setup));
    const panes = await tmux.run('tmux', ['list-panes', '-t', `${SESSION}:sessions`, '-F', '#{pane_title}'], { cwd: root });
    assert.deepEqual(linesOf(panes.stdout), PANE_TITLES, outputOf(panes));
    const windows = await tmux.run('tmux', ['list-windows', '-t', SESSION, '-F', '#{window_name}'], { cwd: root });
    assert.deepEqual(linesOf(windows.stdout), WINDOW_NAMES, outputOf(windows));
  } finally {
    await tmux.run('tmux', ['kill-session', '-t', SESSION], { cwd: root });
  }
});

function setupOf(args, { env, cwd }) {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [MAIN_PATH, ...args],
      { env, cwd, timeout: TIMEOUT_MS, windowsHide: true },
      (error, stdout, stderr) => {
        resolve({ code: error ? (Number.isInteger(error.code) ? error.code : -1) : 0, stdout, stderr });
      },
    );
    child.stdin.end();
  });
}

function linesOf(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

function outputOf({ stdout = '', stderr = '' }) {
  return `stdout:\n${stdout}\nstderr:\n${stderr}`;
}
