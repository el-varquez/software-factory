import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { configPathOf, configTextOf, loadConfig } from '../../src/config/load.js';

const MAIN_PATH = path.join(import.meta.dirname, '..', '..', 'src', 'launch', 'main.js');
const CLONE_ROOT = path.join(import.meta.dirname, '..', '..', '..');
const USAGE = 'Usage: npm run launch -- --projects <dir> --target <terminal|tmux|desktop> [--dry-run]\n';
const IS_WINDOWS = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

let root;
let emptyBin;
let fakeHome;

before(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'factory-launch-'));
  emptyBin = path.join(root, 'bin');
  fakeHome = path.join(root, 'home');
  await mkdir(emptyBin);
  await mkdir(fakeHome);
});

after(async () => {
  await rm(root, { recursive: true, force: true });
});

function childEnvOf() {
  const env = { PATH: emptyBin, HOME: fakeHome, USERPROFILE: fakeHome };
  if (IS_WINDOWS) {
    env.SystemRoot = process.env.SystemRoot;
  }
  return env;
}

function runMain(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [MAIN_PATH, ...args], { env: childEnvOf() }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
  });
}

async function writeConfigText(folder, text) {
  await mkdir(path.dirname(configPathOf(folder)), { recursive: true });
  await writeFile(configPathOf(folder), text);
}

async function writeValidConfig(folder) {
  const config = defaultConfigOf({ projectsFolder: folder, userName: 'Ana' });
  await writeConfigText(folder, configTextOf(config));
}

function boardStartOf(cloneRoot) {
  return IS_WINDOWS
    ? `nt --title Board --suppressApplicationTitle -d "${cloneRoot}" cmd.exe`
    : `cd '\\''${cloneRoot}'\\'' && node server/src/board/main.js`;
}

test('a dry run prints the launch commands', { skip: !IS_WINDOWS && !IS_MAC }, async () => {
  const projectsFolder = path.join(root, 'My Projects');
  await writeValidConfig(projectsFolder);
  const { code, stdout } = await runMain([
    '--projects', projectsFolder, '--target', 'terminal', '--dry-run',
  ]);
  assert.equal(code, 0);
  assert.ok(stdout.includes(IS_WINDOWS ? 'wt.exe -w new' : 'osascript -e'), stdout);
  assert.ok(stdout.includes(boardStartOf(CLONE_ROOT)), stdout);
  assert.deepEqual(await readdir(fakeHome), []);
});

test('a folder with no config says to run setup first', async () => {
  const folder = path.join(root, 'No Config');
  const { code, stdout } = await runMain([
    '--projects', folder, '--target', 'terminal', '--dry-run',
  ]);
  assert.equal(code, 1);
  assert.equal(stdout, `No factory config at ${configPathOf(folder)}. Run npm run setup first.\n`);
});

test('a config that is not valid lists its errors', async () => {
  const folder = path.join(root, 'Invalid Config');
  await writeConfigText(folder, '{ "version": 2 }');
  const loaded = await loadConfig(folder);
  const { code, stdout } = await runMain([
    '--projects', folder, '--target', 'terminal', '--dry-run',
  ]);
  assert.equal(loaded.kind, 'invalid');
  assert.equal(code, 1);
  assert.deepEqual(stdout.trimEnd().split('\n'), loaded.errors);
});

test('a missing or unknown flag prints the usage line', async () => {
  const folder = path.join(root, 'My Projects');
  const cases = [
    ['--projects', folder, '--dry-run'],
    ['--target', 'terminal', '--dry-run'],
    ['--projects', '', '--target', 'terminal', '--dry-run'],
    ['--projects', folder, '--target', 'terminal', '--nope', '--dry-run'],
  ];
  for (const args of cases) {
    const { code, stdout } = await runMain(args);
    assert.equal(code, 1, args.join(' '));
    assert.equal(stdout, USAGE, args.join(' '));
  }
});
