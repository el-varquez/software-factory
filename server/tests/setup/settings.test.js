import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settingsAfter } from '../../src/setup/settings.js';

const FACTORY_DIR = '/example/projects/.factory';
const SETTINGS_PATH = 'projects/.claude/settings.json';
const NOT_OBJECT_ERROR =
  'projects/.claude/settings.json is not a JSON object. Fix it or move it away, then run setup again.';
const ENV_ERROR =
  'projects/.claude/settings.json: env is not a JSON object. Fix it or move it away, then run setup again.';

test('no settings file gets FACTORY_DIR only', () => {
  assert.deepEqual(settingsAfter(null, FACTORY_DIR, SETTINGS_PATH), {
    text: '{\n  "env": {\n    "FACTORY_DIR": "/example/projects/.factory"\n  }\n}\n',
  });
});

test('other keys stay as they were', () => {
  const existing = '{"model":"x","env":{"A":"1"},"permissions":{"allow":["Bash(ls)"]}}';
  assert.deepEqual(settingsAfter(existing, FACTORY_DIR, SETTINGS_PATH), {
    text: [
      '{',
      '  "model": "x",',
      '  "env": {',
      '    "A": "1",',
      '    "FACTORY_DIR": "/example/projects/.factory"',
      '  },',
      '  "permissions": {',
      '    "allow": [',
      '      "Bash(ls)"',
      '    ]',
      '  }',
      '}',
      '',
    ].join('\n'),
  });
});

test('an invalid settings.json is an error', () => {
  assert.deepEqual(settingsAfter('{ "model": ', FACTORY_DIR, SETTINGS_PATH), {
    error: NOT_OBJECT_ERROR,
  });
});

test('an array is an error', () => {
  assert.deepEqual(settingsAfter('[]', FACTORY_DIR, SETTINGS_PATH), { error: NOT_OBJECT_ERROR });
});

test('an env that is not an object is an error', () => {
  assert.deepEqual(settingsAfter('{"env":"x"}', FACTORY_DIR, SETTINGS_PATH), {
    error: ENV_ERROR,
  });
});

test('the same FACTORY_DIR is unchanged', () => {
  const existing = '{"env":{"FACTORY_DIR":"/example/projects/.factory"}}';
  assert.deepEqual(settingsAfter(existing, FACTORY_DIR, SETTINGS_PATH), { text: null });
});

test('a settings.json with a byte order mark is accepted and written back without it', () => {
  assert.deepEqual(settingsAfter('\uFEFF{"model":"x"}', FACTORY_DIR, SETTINGS_PATH), {
    text: [
      '{',
      '  "model": "x",',
      '  "env": {',
      '    "FACTORY_DIR": "/example/projects/.factory"',
      '  }',
      '}',
      '',
    ].join('\n'),
  });
});

test('a settings.json with a byte order mark and the same FACTORY_DIR is unchanged', () => {
  const existing = '\uFEFF{"env":{"FACTORY_DIR":"/example/projects/.factory"}}';
  assert.deepEqual(settingsAfter(existing, FACTORY_DIR, SETTINGS_PATH), { text: null });
});

test('a different FACTORY_DIR is replaced where it stands', () => {
  const existing = '{"env":{"FACTORY_DIR":"/old/.factory","A":"1"}}';
  assert.deepEqual(settingsAfter(existing, FACTORY_DIR, SETTINGS_PATH), {
    text: '{\n  "env": {\n    "FACTORY_DIR": "/example/projects/.factory",\n    "A": "1"\n  }\n}\n',
  });
});
