import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { historyTexts, rangeTexts, treeTexts } from '../../src/checks/git-sources.js';
import { identityHits, scanText } from '../../src/checks/scan.js';

const LOGIN = 'ana-dev';
const OPTIONS = { privateTerms: ['quokka'], login: LOGIN };
const NOREPLY = { name: 'ana-dev', email: '1+ana-dev@users.noreply.github.com' };
const PERSONAL = { name: 'ana', email: `ana@${'mail'}.test` };
const STRIPPED = ['PRIVATE_TERMS', 'PRIVATE_TERMS_FILE', 'IDENTITY_EMAILS', 'IDENTITY_EMAILS_FILE', 'PR_TITLE', 'PR_BODY'];
const CONFIG_DIR = mkdtempSync(join(tmpdir(), 'privacy-config-'));
const EMPTY_CONFIG = join(CONFIG_DIR, 'empty.gitconfig');
writeFileSync(EMPTY_CONFIG, '');

after(() => rmSync(CONFIG_DIR, { recursive: true, force: true }));

function childEnv() {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: EMPTY_CONFIG };
  for (const name of STRIPPED) delete env[name];
  return env;
}

function git(dir, args) {
  return execFileSync('git', args, { cwd: dir, env: childEnv(), windowsHide: true, maxBuffer: Infinity });
}

function runnerIn(dir) {
  return async (args) => git(dir, args);
}

function head(dir) {
  return git(dir, ['rev-parse', 'HEAD']).toString().trim();
}

function short(sha) {
  return sha.slice(0, 7);
}

function identityArgs(identity) {
  return ['-c', `user.name=${identity.name}`, '-c', `user.email=${identity.email}`];
}

function commit(dir, message, identity = NOREPLY) {
  git(dir, [...identityArgs(identity), 'commit', '--allow-empty', '-m', message]);
}

function write(dir, name, content) {
  writeFileSync(join(dir, name), content);
  git(dir, ['add', name]);
}

async function withRepo(run) {
  const dir = mkdtempSync(join(tmpdir(), 'privacy-repo-'));
  try {
    git(dir, ['init', '-b', 'main']);
    return await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function hitsOf(texts) {
  return texts.flatMap((text) => scanText(text, OPTIONS));
}

test('a term in an intermediate commit fails the range check', () =>
  withRepo(async (dir) => {
    commit(dir, 'root');
    const root = head(dir);
    write(dir, 'a.txt', 'quokka\n');
    commit(dir, 'add a');
    const added = short(head(dir));
    write(dir, 'a.txt', 'fine\n');
    commit(dir, 'fix a');
    const range = await rangeTexts(runnerIn(dir), `${root}..HEAD`);
    assert.deepEqual(hitsOf(range.texts), [{ source: `${added}:a.txt`, line: 1, rule: 'P1', term: 1 }]);
    const tree = await treeTexts(runnerIn(dir));
    assert.deepEqual(hitsOf(tree.texts), []);
  }));

test('commit messages and identities are read', () =>
  withRepo(async (dir) => {
    commit(dir, 'root');
    const root = head(dir);
    commit(dir, 'fix quokka');
    const first = short(head(dir));
    commit(dir, 'later', PERSONAL);
    const second = short(head(dir));
    const range = await rangeTexts(runnerIn(dir), `${root}..HEAD`);
    assert.deepEqual(hitsOf(range.texts), [{ source: `commit ${first} message`, line: 1, rule: 'P1', term: 1 }]);
    assert.deepEqual(identityHits(range.identities, { ...OPTIONS, allowedEmails: [] }), [
      { source: `commit ${second} author`, line: 0, rule: 'P7' },
      { source: `commit ${second} committer`, line: 0, rule: 'P7' },
    ]);
  }));

test('history finds a blob that is no longer in any tree', () =>
  withRepo(async (dir) => {
    commit(dir, 'root');
    write(dir, 'a.txt', 'quokka\n');
    commit(dir, 'add a');
    const blob = short(git(dir, ['rev-parse', 'HEAD:a.txt']).toString().trim());
    write(dir, 'a.txt', 'fine\n');
    commit(dir, 'fix a');
    const history = await historyTexts(runnerIn(dir));
    assert.deepEqual(hitsOf(history.texts), [{ source: `${blob}:a.txt`, line: 1, rule: 'P1', term: 1 }]);
  }));

test('binary blobs are skipped and counted', () =>
  withRepo(async (dir) => {
    commit(dir, 'root');
    write(dir, 'data.bin', Buffer.from([0, 1, 2, 0]));
    commit(dir, 'add data');
    const tree = await treeTexts(runnerIn(dir));
    assert.equal(tree.binary, 1);
    assert.deepEqual(
      tree.texts.map(({ source }) => source),
      ['path:data.bin'],
    );
  }));

test('paths are checked', () =>
  withRepo(async (dir) => {
    commit(dir, 'root');
    write(dir, 'quokka.md', 'ok\n');
    commit(dir, 'add note');
    const tree = await treeTexts(runnerIn(dir));
    assert.deepEqual(hitsOf(tree.texts), [{ source: 'path:quokka.md', line: 1, rule: 'P1', term: 1 }]);
  }));

test('a term in a type change fails the range check', () =>
  withRepo(async (dir) => {
    write(dir, 'a.txt', 'fine\n');
    commit(dir, 'add a');
    const base = head(dir);
    writeFileSync(join(dir, 'scratch.txt'), 'quokka');
    const blob = git(dir, ['hash-object', '-w', 'scratch.txt']).toString().trim();
    git(dir, ['update-index', '--cacheinfo', `120000,${blob},a.txt`]);
    commit(dir, 'make a a symlink');
    const linked = short(head(dir));
    git(dir, ['add', 'a.txt']);
    commit(dir, 'restore a');
    const range = await rangeTexts(runnerIn(dir), `${base}..HEAD`);
    assert.deepEqual(hitsOf(range.texts), [{ source: `${linked}:a.txt`, line: 1, rule: 'P1', term: 1 }]);
  }));

test('a submodule path is checked', () =>
  withRepo(async (dir) => {
    commit(dir, 'root');
    const pinned = head(dir);
    git(dir, ['update-index', '--add', '--cacheinfo', `160000,${pinned},assets/quokka`]);
    commit(dir, 'add submodule');
    const tree = await treeTexts(runnerIn(dir));
    assert.deepEqual(hitsOf(tree.texts), [{ source: 'path:assets/quokka', line: 1, rule: 'P1', term: 1 }]);
  }));

test('a term added by a merge commit fails the range check', () =>
  withRepo(async (dir) => {
    commit(dir, 'root');
    const root = head(dir);
    git(dir, ['checkout', '-b', 'feat']);
    write(dir, 'feat.txt', 'feat\n');
    commit(dir, 'feat work');
    git(dir, ['checkout', 'main']);
    write(dir, 'main.txt', 'main\n');
    commit(dir, 'main work');
    git(dir, [...identityArgs(NOREPLY), 'merge', '--no-ff', '--no-commit', 'feat']);
    write(dir, 'merged.txt', 'quokka\n');
    commit(dir, 'merge feat');
    const merge = short(head(dir));
    const range = await rangeTexts(runnerIn(dir), `${root}..HEAD`);
    assert.deepEqual(hitsOf(range.texts), [{ source: `${merge}:merged.txt`, line: 1, rule: 'P1', term: 1 }]);
  }));
