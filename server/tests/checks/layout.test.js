import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutHitsOf } from '../../src/checks/layout.js';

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
