import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { after, before, test } from 'node:test';
import { createAsk, createProcesses } from '../../src/setup/processes.js';

const TYPED = 'Ana & "Co" %PATH% ^ ! $(x)';
const GIVEN_ENV = { ANA_SETUP: 'on' };
const CHILD_ENV = process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {};
const PARENT_ONLY = 'ANA_SETUP_PARENT_ONLY';

let folder;

before(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'ana-processes-'));
});

after(async () => {
  await rm(folder, { recursive: true, force: true });
});

function fakeSpawnOf(outcome = {}) {
  const starts = [];
  const spawn = (...spawnArgs) => {
    starts.push(spawnArgs);
    return fakeChildOf(outcome);
  };
  return { spawn, starts };
}

function fakeChildOf({ code = 0, signal = null, stdout = '', error = null }) {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stdout.end(stdout);
  setImmediate(() => {
    if (error !== null) {
      child.emit('error', error);
    }
    child.emit('close', code, signal);
  });
  return child;
}

function discardingOutput() {
  return new Writable({
    write(chunk, encoding, callback) {
      callback();
    },
  });
}

test('typed text is one argument and never a shell command', async () => {
  for (const platform of ['win32', 'darwin']) {
    const { spawn, starts } = fakeSpawnOf();
    const processes = createProcesses({ env: GIVEN_ENV, platform, spawn });
    await processes.run('git', ['config', '--global', 'user.name', TYPED], { cwd: folder });
    const [file, args, options] = starts[0];
    assert.equal(file, 'git');
    assert.equal(args.at(-1), TYPED);
    assert.equal('shell' in options, false);
  }

  const processes = createProcesses({ env: CHILD_ENV, platform: process.platform });
  const { stdout } = await processes.run(
    process.execPath,
    ['-e', 'process.stdout.write(process.argv[1])', TYPED],
    { cwd: folder },
  );
  assert.equal(stdout, TYPED);
});

test('on windows claude and gh start as one fixed string', async () => {
  const { spawn, starts } = fakeSpawnOf();
  const processes = createProcesses({ env: GIVEN_ENV, platform: 'win32', spawn });
  await processes.run('claude', ['auth', 'login'], { cwd: folder });
  await processes.runInTerminal('gh', ['auth', 'login'], { cwd: folder });
  assert.deepEqual(
    starts.map((spawnArgs) => spawnArgs.length),
    [2, 2],
  );
  assert.equal(starts[0][0], 'claude auth login');
  assert.equal(starts[1][0], 'gh auth login');
  assert.equal(starts[0][1].shell, true);
  assert.equal(starts[1][1].shell, true);
});

test('a shell command refuses a word that is not plain', async () => {
  const { spawn, starts } = fakeSpawnOf();
  const processes = createProcesses({ env: GIVEN_ENV, platform: 'win32', spawn });
  await assert.rejects(
    processes.run('claude', ['a&b'], { cwd: folder }),
    (error) => error instanceof Error && !error.message.includes('a&b'),
  );
  assert.equal(starts.length, 0);
});

test('on macos nothing starts through a shell', async () => {
  const { spawn, starts } = fakeSpawnOf();
  const processes = createProcesses({ env: GIVEN_ENV, platform: 'darwin', spawn });
  await processes.run('claude', ['auth', 'login'], { cwd: folder });
  await processes.runInTerminal('gh', ['auth', 'login'], { cwd: folder });
  assert.deepEqual(
    starts.map(([file, args]) => [file, args]),
    [
      ['claude', ['auth', 'login']],
      ['gh', ['auth', 'login']],
    ],
  );
  for (const [, , options] of starts) {
    assert.equal('shell' in options, false);
  }
});

test('every child gets the given env only', async () => {
  for (const platform of ['win32', 'darwin']) {
    const { spawn, starts } = fakeSpawnOf();
    const processes = createProcesses({ env: GIVEN_ENV, platform, spawn });
    await processes.run('claude', ['auth', 'status'], { cwd: folder });
    await processes.run('git', ['--version'], { cwd: folder });
    await processes.runInTerminal('git', ['config', '--global', 'user.name', 'Ana'], { cwd: folder });
    for (const spawnArgs of starts) {
      assert.deepEqual(spawnArgs.at(-1).env, GIVEN_ENV);
    }
  }

  process.env[PARENT_ONLY] = 'set';
  try {
    const processes = createProcesses({ env: CHILD_ENV, platform: process.platform });
    const { stdout } = await processes.run(
      process.execPath,
      ['-e', `process.stdout.write(String(process.env.${PARENT_ONLY}))`],
      { cwd: folder },
    );
    assert.equal(stdout, 'undefined');
  } finally {
    delete process.env[PARENT_ONLY];
  }
});

test('a missing program is code -1', async () => {
  const error = Object.assign(new Error('spawn ana-missing ENOENT'), { code: 'ENOENT' });
  const { spawn } = fakeSpawnOf({ code: -2, error });
  const processes = createProcesses({ env: GIVEN_ENV, platform: 'linux', spawn });
  assert.deepEqual(await processes.run('ana-missing', [], { cwd: folder }), { code: -1, stdout: '' });
  assert.equal(await processes.runInTerminal('ana-missing', [], { cwd: folder }), -1);
});

test('a program ended by a signal is code -1', async () => {
  const { spawn } = fakeSpawnOf({ code: null, signal: 'SIGTERM' });
  const processes = createProcesses({ env: GIVEN_ENV, platform: 'linux', spawn });
  assert.equal((await processes.run('git', ['--version'], { cwd: folder })).code, -1);
  assert.equal(await processes.runInTerminal('git', ['--version'], { cwd: folder }), -1);
});

test('a question leaves nothing reading the input', async () => {
  const input = new PassThrough();
  const ask = createAsk({ input, output: discardingOutput() });
  const answer = ask('Your name for git commits: ');
  input.write('Ana\n');
  assert.equal(await answer, 'Ana');
  assert.equal(input.isPaused(), true);
  assert.equal(input.listenerCount('data'), 0);
});

test('input that ends answers null', async () => {
  const input = new PassThrough();
  const ask = createAsk({ input, output: discardingOutput() });
  const answer = ask('Your email for git commits: ');
  input.end();
  assert.equal(await answer, null);
});

test('a question after the input has ended answers null', { timeout: 2000 }, async () => {
  const input = new PassThrough();
  const ask = createAsk({ input, output: discardingOutput() });
  input.write('Ana\n');
  input.end();
  assert.equal(await ask('Your name for git commits: '), 'Ana');
  assert.equal(await ask('Your email for git commits: '), null);
  assert.equal(await ask('Your email for git commits: '), null);
});
