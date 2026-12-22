import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checksFolderOf, MIN_CLAUDE, mustHaveMissesOf, versionAtLeast } from '../../src/setup/checks.js';
import { nodeProblemOf } from '../../src/setup/node-gate.js';

const CHECKS_CWD = path.join(os.tmpdir(), 'Ana Checks');
const OK = Object.freeze({ code: 0, stdout: '' });
const FAILED = Object.freeze({ code: 1, stdout: '' });
const NOT_FOUND = Object.freeze({ code: -1, stdout: '' });
const INSTALLED_PLUGINS = JSON.stringify([
  { id: 'superpowers@claude-plugins-official', version: '1.0.0', scope: 'user', enabled: true },
  { id: 'mattpocock-skills@claude-plugins-official', version: '1.0.0', scope: 'user', enabled: true },
]);
const PRESENT = Object.freeze({
  'claude --version': { code: 0, stdout: '2.1.337 (Claude Code)\n' },
  'claude auth status': OK,
  'git --version': { code: 0, stdout: 'git version 2.47.0\n' },
  'git config --get user.name': { code: 0, stdout: 'Ana\n' },
  'git config --get user.email': { code: 0, stdout: 'ana@example.com\n' },
  'gh --version': { code: 0, stdout: 'gh version 2.60.0\n' },
  'gh auth status': OK,
  'claude plugin list --json': { code: 0, stdout: INSTALLED_PLUGINS },
});

function fakeRunOf(table) {
  const calls = [];
  const run = async (file, args, options) => {
    calls.push({ file, args, options });
    return table[[file, ...args].join(' ')] ?? NOT_FOUND;
  };
  return { run, calls };
}

async function checkWith(table, platform = 'win32') {
  const { run, calls } = fakeRunOf(table);
  const misses = await mustHaveMissesOf({ run, platform, cwd: CHECKS_CWD });
  return { misses, calls };
}

const keysOf = (misses) => misses.map((miss) => miss.key);
const messagesOf = (misses) => misses.map((miss) => miss.message);
const commandsOf = (calls) => calls.map(({ file, args }) => [file, ...args].join(' '));

test('everything present gives no misses', async () => {
  const { misses, calls } = await checkWith(PRESENT);
  assert.deepEqual(misses, []);
  for (const call of calls) {
    assert.deepEqual(call.options, { cwd: CHECKS_CWD });
  }
});

test('a missing claude names how to install it', async () => {
  const table = { ...PRESENT, 'claude --version': NOT_FOUND };

  const windows = await checkWith(table, 'win32');
  assert.deepEqual(keysOf(windows.misses), ['claude-missing']);
  assert.equal(
    windows.misses[0].message,
    'Claude Code is not installed. Windows: irm https://claude.ai/install.ps1 | iex (PowerShell). Then run npm run setup again.',
  );
  assert.deepEqual(commandsOf(windows.calls).filter((command) => command.startsWith('claude')), [
    'claude --version',
  ]);

  const mac = await checkWith(table, 'darwin');
  assert.deepEqual(keysOf(mac.misses), ['claude-missing']);
  assert.ok(mac.misses[0].message.includes('curl -fsSL https://claude.ai/install.sh'));
});

test('an old claude names claude update', async () => {
  const table = { ...PRESENT, 'claude --version': { code: 0, stdout: '2.1.336 (Claude Code)\n' } };
  const { misses } = await checkWith(table);
  assert.deepEqual(keysOf(misses), ['claude-old']);
  assert.deepEqual(messagesOf(misses), [
    'Claude Code 2.1.336 is older than 2.1.337. Run claude update, then npm run setup again.',
  ]);
});

test('2.1.1000 is newer than 2.1.337', async () => {
  assert.equal(versionAtLeast('2.1.1000', MIN_CLAUDE), true);
  const table = { ...PRESENT, 'claude --version': { code: 0, stdout: '2.1.1000 (Claude Code)\n' } };
  const { misses } = await checkWith(table);
  assert.deepEqual(misses, []);
});

test('a signed-out claude', async () => {
  const { misses } = await checkWith({ ...PRESENT, 'claude auth status': FAILED });
  assert.deepEqual(keysOf(misses), ['claude-signed-out']);
  assert.equal(misses[0].message, 'Claude Code is not signed in. Run claude auth login, then npm run setup again.');
});

test('missing git and gh are both listed', async () => {
  const table = { ...PRESENT, 'git --version': NOT_FOUND, 'gh --version': NOT_FOUND };
  const { misses, calls } = await checkWith(table, 'win32');
  assert.deepEqual(keysOf(misses), ['git', 'gh-missing']);
  assert.equal(
    misses[0].message,
    'git is not installed. Windows: winget install Git.Git. Then run npm run setup again.',
  );
  assert.equal(commandsOf(calls).some((command) => command.startsWith('git config')), false);
  assert.equal(commandsOf(calls).includes('gh auth status'), false);
});

test('gh signed out', async () => {
  const { misses } = await checkWith({ ...PRESENT, 'gh auth status': FAILED });
  assert.deepEqual(keysOf(misses), ['gh-signed-out']);
  assert.equal(misses[0].message, 'The GitHub CLI is not signed in. Run gh auth login, then npm run setup again.');
});

test('a missing gh on windows is missing, not signed out', async () => {
  const { misses, calls } = await checkWith({ ...PRESENT, 'gh --version': FAILED }, 'win32');
  assert.deepEqual(keysOf(misses), ['gh-missing']);
  assert.equal(
    misses[0].message,
    'The GitHub CLI (gh) is not installed. Windows: winget install GitHub.cli. Then run gh auth login and npm run setup again.',
  );
  assert.equal(commandsOf(calls).includes('gh auth status'), false);
});

test('a superpowers that is turned off names claude plugin enable and its id', async () => {
  const plugins = JSON.stringify([
    { id: 'superpowers@superpowers-marketplace', enabled: false },
    { id: 'mattpocock-skills@claude-plugins-official', enabled: true },
  ]);
  const { misses } = await checkWith({ ...PRESENT, 'claude plugin list --json': { code: 0, stdout: plugins } });
  assert.deepEqual(keysOf(misses), ['superpowers-off']);
  assert.equal(
    misses[0].message,
    'The superpowers plugin is installed but turned off. Run claude plugin enable superpowers@superpowers-marketplace, then npm run setup again.',
  );
});

test('plugins from any marketplace count', async () => {
  const plugins = JSON.stringify([
    { id: 'superpowers@superpowers-marketplace', enabled: true },
    { id: 'mattpocock-skills@example-market', enabled: true },
  ]);
  const { misses } = await checkWith({ ...PRESENT, 'claude plugin list --json': { code: 0, stdout: plugins } });
  assert.deepEqual(misses, []);
});

test('a missing plugin names its install command', async () => {
  const { misses } = await checkWith({ ...PRESENT, 'claude plugin list --json': { code: 0, stdout: '[]' } });
  assert.deepEqual(keysOf(misses), ['superpowers', 'mattpocock-skills']);
  assert.deepEqual(messagesOf(misses), [
    'The superpowers plugin is not installed. Run claude plugin install superpowers --marketplace anthropics/claude-plugins-official, then npm run setup again.',
    'The mattpocock-skills plugin is not installed. Run claude plugin install mattpocock-skills --marketplace anthropics/claude-plugins-official, then npm run setup again.',
  ]);
});

test('a git name or email that is missing or blank is a miss', async () => {
  const cases = [
    { key: 'git-name', table: { 'git config --get user.name': FAILED } },
    { key: 'git-name', table: { 'git config --get user.name': { code: 0, stdout: '  \n' } } },
    { key: 'git-email', table: { 'git config --get user.email': FAILED } },
    { key: 'git-email', table: { 'git config --get user.email': { code: 0, stdout: '  \n' } } },
  ];
  for (const { key, table } of cases) {
    const { misses } = await checkWith({ ...PRESENT, ...table });
    assert.deepEqual(keysOf(misses), [key]);
  }

  const { misses } = await checkWith({
    ...PRESENT,
    'git config --get user.name': FAILED,
    'git config --get user.email': FAILED,
  });
  assert.deepEqual(keysOf(misses), ['git-name', 'git-email']);
  assert.deepEqual(messagesOf(misses), [
    'git has no name for your commits. Run git config --global user.name "Your Name", then npm run setup again.',
    'git has no email for your commits. Run git config --global user.email "you@example.com", then npm run setup again.',
  ]);
});

test('the checks folder is the projects folder when given, else home', () => {
  const projects = path.join(os.tmpdir(), 'Ana Projects');
  const home = path.join(os.tmpdir(), 'Ana');
  const isFolder = (folder) => folder === projects;
  assert.equal(checksFolderOf({ projects, home, isFolder }), projects);
  assert.equal(checksFolderOf({ projects: path.join(os.tmpdir(), 'Not There'), home, isFolder }), home);
  assert.equal(checksFolderOf({ projects: undefined, home, isFolder }), home);
});

test('a plugin list that is not JSON is its own message', async () => {
  const table = { ...PRESENT, 'claude plugin list --json': { code: 0, stdout: 'Error: no list\n' } };
  const { misses } = await checkWith(table);
  assert.deepEqual(keysOf(misses), ['plugin-list']);
  assert.equal(
    misses[0].message,
    'Could not read the installed plugins (claude plugin list --json gave no list). Update Claude Code with claude update, then run npm run setup again.',
  );
});

test('every miss is listed at once', async () => {
  const table = {
    ...PRESENT,
    'claude --version': NOT_FOUND,
    'git --version': NOT_FOUND,
    'gh --version': NOT_FOUND,
  };
  const { misses } = await checkWith(table);
  assert.deepEqual(keysOf(misses), ['claude-missing', 'git', 'gh-missing']);
});

test('node 22 is refused and node 24 passes', () => {
  assert.equal(
    nodeProblemOf('22.12.0'),
    'Node.js 24 or later is needed (found 22.12.0). Install it from https://nodejs.org (Windows: winget install OpenJS.NodeJS.LTS; macOS: brew install node), then run npm run setup again.',
  );
  assert.equal(nodeProblemOf('24.0.0'), null);
});
