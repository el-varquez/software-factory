import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it, test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { validateConfig } from '../../src/config/schema.js';

let projectsFolder;
let elsewhereFolder;

before(async () => {
  projectsFolder = await mkdtemp(path.join(os.tmpdir(), 'factory-test-'));
  elsewhereFolder = await mkdtemp(path.join(os.tmpdir(), 'factory-test-'));
});

after(async () => {
  await rm(projectsFolder, { recursive: true, force: true });
  await rm(elsewhereFolder, { recursive: true, force: true });
});

function configWith(change) {
  const config = defaultConfigOf({ projectsFolder, userName: 'Ana' });
  change(config);
  return config;
}

function namesPath(error, keyPath) {
  return error.startsWith(`${keyPath}: `) || error.startsWith(`${keyPath}[`);
}

const WRONG_VALUES = [
  ['version 2', 'version', (c) => { c.version = 2; }],
  ['userName empty', 'userName', (c) => { c.userName = ''; }],
  ['userName 61 characters', 'userName', (c) => { c.userName = 'a'.repeat(61); }],
  ['projectsFolder relative', 'projectsFolder', (c) => { c.projectsFolder = 'projects'; }],
  ['mainBranch starting with a dash', 'mainBranch', (c) => { c.mainBranch = '-x'; }],
  ['workers empty', 'workers', (c) => { c.workers = []; }],
  ['workers seven names', 'workers', (c) => { c.workers = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7']; }],
  ['workers repeated in any case', 'workers', (c) => { c.workers = ['A', 'a']; }],
  ['workers role name', 'workers', (c) => { c.workers = ['reviewer']; }],
  ['workers bad name', 'workers', (c) => { c.workers = ['Bad Name']; }],
  ['models.builder with a space', 'models.builder', (c) => { c.models.builder = 'has space'; }],
  ['models.builderEffort huge', 'models.builderEffort', (c) => { c.models.builderEffort = 'huge'; }],
  ['models.builderEffort null', 'models.builderEffort', (c) => { c.models.builderEffort = null; }],
  ['models.builderFix full id', 'models.builderFix', (c) => { c.models.builderFix = 'opus[1m]'; }],
  ['models.sessions.adviser null', 'models.sessions.adviser', (c) => { c.models.sessions.adviser = null; }],
  [
    'models.sessions.workers.model null',
    'models.sessions.workers.model',
    (c) => { c.models.sessions.workers.model = null; },
  ],
  [
    'models.sessions.reviewer.effort huge',
    'models.sessions.reviewer.effort',
    (c) => { c.models.sessions.reviewer.effort = 'huge'; },
  ],
  [
    'models.sessions.reviewer.effort missing',
    'models.sessions.reviewer.effort',
    (c) => { delete c.models.sessions.reviewer.effort; },
  ],
  [
    'critical 13 items',
    'critical',
    (c) => { c.critical = Array.from({ length: 13 }, (_, index) => `rule ${index}`); },
  ],
  ['critical empty text', 'critical', (c) => { c.critical = ['']; }],
  ['board.port 80', 'board.port', (c) => { c.board.port = 80; }],
  ['board.port 4317.5', 'board.port', (c) => { c.board.port = 4317.5; }],
  ['board.repos without a slash', 'board.repos', (c) => { c.board.repos = ['nope']; }],
  ['extra top-level key', 'extra', (c) => { c.extra = true; }],
  ['extra models key', 'models.other', (c) => { c.models.other = 'x'; }],
  [
    'extra workers session key',
    'models.sessions.workers.speed',
    (c) => { c.models.sessions.workers.speed = 'fast'; },
  ],
];

describe('each wrong value names its key path', () => {
  for (const [name, keyPath, change] of WRONG_VALUES) {
    it(name, () => {
      const errors = validateConfig(configWith(change));
      assert.ok(errors.some((error) => namesPath(error, keyPath)), JSON.stringify(errors));
    });
  }
});

test('the default config is valid', () => {
  assert.deepEqual(validateConfig(defaultConfigOf({ projectsFolder, userName: 'Ana' })), []);
});

test('every effort level and opus[1m] are accepted', () => {
  for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) {
    const config = configWith((c) => {
      c.models.sessions.workers = { model: 'opus[1m]', effort };
    });
    assert.deepEqual(validateConfig(config), []);
  }
});

test('projectsFolder must be the folder the config sits in', () => {
  const configPath = path.join(elsewhereFolder, '.factory', 'config.json');
  const errors = validateConfig(defaultConfigOf({ projectsFolder, userName: 'Ana' }), { configPath });
  assert.equal(errors.length, 1, JSON.stringify(errors));
  assert.ok(errors[0].startsWith('projectsFolder:'), errors[0]);
});

test('the error texts setup shows are exact', () => {
  const modelNameText =
    'use opus, sonnet, haiku or a full model id (letters, digits and . _ - [ ])';
  const modelAliasText = 'use a model alias such as sonnet, not a full id';
  const effortText = 'use low, medium, high, xhigh or max';
  const unknownKeyText = 'not a known key';
  const cases = [
    ['models.builder', (c) => { c.models.builder = 'has space'; }, modelNameText],
    [
      'models.sessions.workers.model',
      (c) => { c.models.sessions.workers.model = null; },
      modelNameText,
    ],
    ['models.builderFix', (c) => { c.models.builderFix = 'opus[1m]'; }, modelAliasText],
    ['models.builderEffort', (c) => { c.models.builderEffort = 'huge'; }, effortText],
    [
      'models.sessions.reviewer.effort',
      (c) => { c.models.sessions.reviewer.effort = 'huge'; },
      effortText,
    ],
    ['extra', (c) => { c.extra = true; }, unknownKeyText],
    ['models.other', (c) => { c.models.other = 'x'; }, unknownKeyText],
    [
      'models.sessions.workers.speed',
      (c) => { c.models.sessions.workers.speed = 'fast'; },
      unknownKeyText,
    ],
  ];
  for (const [keyPath, change, text] of cases) {
    const errors = validateConfig(configWith(change));
    assert.deepEqual(errors, [`${keyPath}: ${text}`], `${keyPath}: ${JSON.stringify(errors)}`);
  }
});
