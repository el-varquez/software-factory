import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../src/checks/privacy.js', import.meta.url));
const NOREPLY = { name: 'ana-dev', email: '1+ana-dev@users.noreply.github.com' };
const ADDRESS = `ana.dev@${'mail'}.test`;
const OTHER = `other@${'mail'}.test`;
const OK_LINE = /^privacy: OK — \d+ files, \d+ commits, \d+ texts checked \(\d+ binary skipped\)$/m;
const STRIPPED = ['PRIVATE_TERMS', 'PRIVATE_TERMS_FILE', 'IDENTITY_EMAILS', 'IDENTITY_EMAILS_FILE', 'PR_TITLE', 'PR_BODY'];
const CONFIG_DIR = mkdtempSync(join(tmpdir(), 'privacy-config-'));
const EMPTY_CONFIG = join(CONFIG_DIR, 'empty.gitconfig');
writeFileSync(EMPTY_CONFIG, '');

after(() => rmSync(CONFIG_DIR, { recursive: true, force: true }));

function childEnv(extra) {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: EMPTY_CONFIG };
  for (const name of STRIPPED) delete env[name];
  return { ...env, ...extra };
}

function git(dir, args) {
  return execFileSync('git', args, { cwd: dir, env: childEnv({}), windowsHide: true, maxBuffer: Infinity });
}

function commitFile(dir, name, content, identity = NOREPLY) {
  writeFileSync(join(dir, name), content);
  git(dir, ['add', name]);
  git(dir, [
    '-c',
    `user.name=${identity.name}`,
    '-c',
    `user.email=${identity.email}`,
    'commit',
    '-m',
    'add file',
  ]);
}

function withRepo(run) {
  const dir = mkdtempSync(join(tmpdir(), 'privacy-repo-'));
  try {
    git(dir, ['init', '-b', 'main']);
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runPrivacy(dir, args, extraEnv = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: dir,
    env: childEnv(extraEnv),
    encoding: 'utf8',
    windowsHide: true,
  });
}

test('a missing private list exits 2 with the message', () =>
  withRepo((dir) => {
    commitFile(dir, 'README.md', 'hello\n');
    const result = runPrivacy(dir, []);
    assert.equal(result.status, 2);
    assert.equal(
      result.stderr.trim(),
      'privacy: the private term list is missing (PRIVATE_TERMS or PRIVATE_TERMS_FILE)',
    );
    assert.doesNotMatch(result.stdout, /OK/);
  }));

test('--public-only runs without the list (exit 0 on a clean repo)', () =>
  withRepo((dir) => {
    commitFile(dir, 'README.md', 'hello\n');
    const result = runPrivacy(dir, ['--public-only']);
    assert.equal(result.status, 0);
    assert.match(result.stdout.trim(), OK_LINE);
  }));

test('--public-only runs with an empty list', () =>
  withRepo((dir) => {
    commitFile(dir, 'README.md', 'hello\n');
    const result = runPrivacy(dir, ['--public-only'], { PRIVATE_TERMS: '' });
    assert.equal(result.status, 0);
    assert.match(result.stdout.trim(), OK_LINE);
  }));

test('an empty private list counts as missing', () =>
  withRepo((dir) => {
    commitFile(dir, 'README.md', 'hello\n');
    const result = runPrivacy(dir, [], { PRIVATE_TERMS: '  \n  ' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /the private term list is missing/);
  }));

test('the PR body is checked', () =>
  withRepo((dir) => {
    commitFile(dir, 'README.md', 'hello\n');
    const result = runPrivacy(dir, ['--pr-text'], { PR_BODY: 'quokka', PRIVATE_TERMS: 'quokka' });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^PR body:1: P1 #1$/m);
    assert.doesNotMatch(result.stdout, /quokka/);
  }));

test('a clean repo prints the OK line with counts', () =>
  withRepo((dir) => {
    commitFile(dir, 'README.md', 'hello\n');
    const result = runPrivacy(dir, [], { PRIVATE_TERMS: 'quokka' });
    assert.equal(result.status, 0);
    assert.match(result.stdout.trim(), OK_LINE);
  }));

test('--pr-text with no title and no body stops the check', () =>
  withRepo((dir) => {
    commitFile(dir, 'README.md', 'hello\n');
    const result = runPrivacy(dir, ['--pr-text'], { PRIVATE_TERMS: 'quokka' });
    assert.equal(result.status, 2);
    assert.equal(result.stderr.trim(), 'privacy: PR_TITLE and PR_BODY are both missing');
    assert.doesNotMatch(result.stdout, /OK/);
  }));

test('an unknown flag stops the check', () =>
  withRepo((dir) => {
    commitFile(dir, 'README.md', 'hello\n');
    const result = runPrivacy(dir, ['--bogus'], { PRIVATE_TERMS: 'quokka' });
    assert.equal(result.status, 2);
    assert.doesNotMatch(result.stdout, /OK/);
  }));

test('a private term in a file name is never printed', () =>
  withRepo((dir) => {
    commitFile(dir, 'quokka.md', 'ok\n');
    const result = runPrivacy(dir, [], { PRIVATE_TERMS: 'quokka' });
    assert.equal(result.status, 1);
    assert.ok(result.stdout.includes('path:[#1].md:1: P1 #1'));
    assert.doesNotMatch(result.stdout, /quokka/i);
    assert.doesNotMatch(result.stderr, /quokka/i);
  }));

test('a refused identity email is never printed by the script', () =>
  withRepo((dir) => {
    commitFile(dir, 'README.md', 'hello\n', { name: 'ana', email: ADDRESS });
    const result = runPrivacy(dir, ['--history'], { PRIVATE_TERMS: 'quokka', IDENTITY_EMAILS: OTHER });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^commit [0-9a-f]{7} author: P7$/m);
    assert.doesNotMatch(result.stdout, /@mail/);
    assert.doesNotMatch(result.stdout + result.stderr, /ana\.dev/);
  }));
