import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layoutHitsOf } from '../../src/checks/layout.js';

const SCRIPT = fileURLToPath(new URL('../../src/checks/layout.js', import.meta.url));
const CHECKS_DIR = fileURLToPath(new URL('../../src/checks', import.meta.url));
const CONFIG_DIR = mkdtempSync(join(tmpdir(), 'layout-config-'));
const EMPTY_CONFIG = join(CONFIG_DIR, 'empty.gitconfig');
writeFileSync(EMPTY_CONFIG, '');

after(() => rmSync(CONFIG_DIR, { recursive: true, force: true }));

function childEnv() {
  return { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: EMPTY_CONFIG };
}

function git(dir, args) {
  return execFileSync('git', args, { cwd: dir, env: childEnv(), windowsHide: true });
}

function withRepo(run) {
  const dir = mkdtempSync(join(tmpdir(), 'layout-repo-'));
  try {
    git(dir, ['init', '-b', 'main']);
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function trackFile(dir, name) {
  writeFileSync(join(dir, name), 'content\n');
  git(dir, ['add', name]);
}

function runLayout(script, dir) {
  return spawnSync(process.execPath, [script], {
    cwd: dir,
    env: childEnv(),
    encoding: 'utf8',
    windowsHide: true,
  });
}

function withLinkedChecks(scriptName, run) {
  const root = mkdtempSync(join(tmpdir(), 'layout-linked-'));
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

test('the planned tree has no hits', () => {
  const plannedTree = [
    'README.md',
    'LICENSE',
    'package.json',
    'package-lock.json',
    '.gitignore',
    '.gitattributes',
    '.github/workflows/ci.yml',
    'client/src/index.html',
    'client/tests/scene.test.js',
    'client/assets/mock-up.html',
    'server/src/config/defaults.js',
    'server/src/checks/layout.js',
    'server/tests/checks/layout.test.js',
    'server/assets/templates/rules/factory.md',
    'server/plugin/software-factory-board/.claude-plugin/plugin.json',
    'server/plugin/software-factory-board/hooks/board.tsx',
    'server/plugin/software-factory-board/types/index.d.ts',
    'server/plugin/software-factory-board/tests/board.test.tsx',
  ];
  assert.deepEqual(layoutHitsOf(plannedTree), []);
});

test('a loose root file is L1', () => {
  assert.deepEqual(layoutHitsOf(['notes.txt']), [{ path: 'notes.txt', rule: 'L1' }]);
  assert.deepEqual(layoutHitsOf(['docs/a.md']), [{ path: 'docs/a.md', rule: 'L1' }]);
});

test('a client entry outside src tests assets is L2', () => {
  assert.deepEqual(layoutHitsOf(['client/lib/a.js', 'client/a.js']), [
    { path: 'client/lib/a.js', rule: 'L2' },
    { path: 'client/a.js', rule: 'L2' },
  ]);
});

test('a server entry outside src tests assets plugin is L3', () => {
  assert.deepEqual(layoutHitsOf(['server/scripts/a.js', 'server/a.js']), [
    { path: 'server/scripts/a.js', rule: 'L3' },
    { path: 'server/a.js', rule: 'L3' },
  ]);
});

test('a second plugin is L4', () => {
  assert.deepEqual(
    layoutHitsOf(['server/plugin/other/.claude-plugin/plugin.json', 'server/plugin/a.txt']),
    [
      { path: 'server/plugin/other/.claude-plugin/plugin.json', rule: 'L4' },
      { path: 'server/plugin/a.txt', rule: 'L4' },
    ],
  );
});

test('a plugin entry outside the four folders is L5', () => {
  assert.deepEqual(
    layoutHitsOf([
      'server/plugin/software-factory-board/skills/x/SKILL.md',
      'server/plugin/software-factory-board/README.md',
    ]),
    [
      { path: 'server/plugin/software-factory-board/skills/x/SKILL.md', rule: 'L5' },
      { path: 'server/plugin/software-factory-board/README.md', rule: 'L5' },
    ],
  );
});

test('the script lists each hit and exits 1', () => {
  withRepo((dir) => {
    trackFile(dir, 'notes.txt');
    const result = runLayout(SCRIPT, dir);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, 'layout: FAILED\nnotes.txt: L1\n');
  });
  withRepo((dir) => {
    trackFile(dir, 'README.md');
    const result = runLayout(SCRIPT, dir);
    assert.equal(result.status, 0);
    assert.equal(result.stdout, 'layout: OK\n');
  });
});

test('the layout check runs through a linked folder', () =>
  withLinkedChecks('layout.js', (script) =>
    withRepo((dir) => {
      trackFile(dir, 'notes.txt');
      const result = runLayout(script, dir);
      assert.equal(result.status, 1);
      assert.match(result.stdout, /^layout: FAILED$/m);
    })));
