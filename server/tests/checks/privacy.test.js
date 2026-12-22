import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../src/checks/privacy.js', import.meta.url));
const CHECKS_DIR = fileURLToPath(new URL('../../src/checks', import.meta.url));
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
  commitStaged(dir, 'add file', identity);
}

function commitStaged(dir, message, identity = NOREPLY) {
  git(dir, [
    '-c',
    `user.name=${identity.name}`,
    '-c',
    `user.email=${identity.email}`,
    'commit',
    '-m',
    message,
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
  return runScript(SCRIPT, dir, args, extraEnv);
}

function runScript(script, dir, args, extraEnv = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: dir,
    env: childEnv(extraEnv),
    encoding: 'utf8',
    windowsHide: true,
  });
}

function configFile(name, content) {
  const path = join(CONFIG_DIR, name);
  writeFileSync(path, content);
  return path;
}

function withLinkedChecks(scriptName, run) {
  const root = mkdtempSync(join(tmpdir(), 'privacy-linked-'));
  const link = join(root, 'link');
  try {
    cpSync(CHECKS_DIR, join(root, 'real'), { recursive: true });
    writeFileSync(join(root, 'real', 'package.json'), '{ "type": "module" }\n');
    symlinkSync(join(root, 'real'), link, 'junction');
    run(join(link, scriptName));
  } finally {
    removeLink(link);
    rmSync(root, { recursive: true, force: true });
  }
}

function removeLink(link) {
  if (existsSync(link)) unlinkSync(link);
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

test('the owner login comes from the origin remote', () =>
  withRepo((dir) => {
    git(dir, ['remote', 'add', 'origin', 'https://github.com/ana-dev/software-factory.git']);
    commitFile(dir, 'notes.txt', 'made by ana-dev\n');
    const hit = runPrivacy(dir, [], { PRIVATE_TERMS: 'quokka' });
    assert.equal(hit.status, 1);
    assert.match(hit.stdout, /: P5$/m);
    commitFile(dir, 'notes.txt', 'see github.com/ana-dev/software-factory\n');
    const clean = runPrivacy(dir, [], { PRIVATE_TERMS: 'quokka' });
    assert.equal(clean.status, 0);
    assert.match(clean.stdout.trim(), OK_LINE);
  }));

test('the private terms are read from a file', () =>
  withRepo((dir) => {
    commitFile(dir, 'notes.txt', 'quokka\n');
    const termsFile = configFile('private-terms.txt', '\nquokka\n');
    const result = runPrivacy(dir, [], { PRIVATE_TERMS_FILE: termsFile });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /notes\.txt:1: P1 #1$/m);
    assert.doesNotMatch(result.stdout, /quokka/i);
  }));

test('the identity allow-list is read from a file', () =>
  withRepo((dir) => {
    commitFile(dir, 'README.md', 'hello\n', { name: 'ana', email: ADDRESS });
    const allowFile = configFile('identity-emails.txt', `${ADDRESS}\n`);
    const allowed = runPrivacy(dir, ['--history'], { PRIVATE_TERMS: 'quokka', IDENTITY_EMAILS_FILE: allowFile });
    assert.equal(allowed.status, 0);
    assert.match(allowed.stdout.trim(), OK_LINE);
    const refused = runPrivacy(dir, ['--history'], { PRIVATE_TERMS: 'quokka' });
    assert.equal(refused.status, 1);
    assert.match(refused.stdout, /^commit [0-9a-f]{7} author: P7$/m);
  }));

test('a range with a hit fails and a bad range stops the check', () =>
  withRepo((dir) => {
    commitFile(dir, 'README.md', 'hello\n');
    const base = git(dir, ['rev-parse', 'HEAD']).toString('utf8').trim();
    commitFile(dir, 'notes.txt', 'quokka\n');
    git(dir, ['rm', 'notes.txt']);
    commitStaged(dir, 'remove file');
    const hit = runPrivacy(dir, ['--range', `${base}..HEAD`], { PRIVATE_TERMS: 'quokka' });
    assert.equal(hit.status, 1);
    assert.match(hit.stdout, /notes\.txt:1: P1 #1$/m);
    const bad = runPrivacy(dir, ['--range', 'no-such-ref..HEAD'], { PRIVATE_TERMS: 'quokka' });
    assert.equal(bad.status, 2);
    assert.doesNotMatch(bad.stdout, /OK/);
  }));

test('the privacy check runs through a linked folder', () =>
  withLinkedChecks('privacy.js', (script) =>
    withRepo((dir) => {
      commitFile(dir, 'notes.txt', 'quokka\n');
      const result = runScript(script, dir, [], { PRIVATE_TERMS: 'quokka' });
      assert.equal(result.status, 1);
      assert.match(result.stdout, /^privacy: FAILED$/m);
    })));
