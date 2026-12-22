import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { boardCommandOf, claudeArgvOf, sessionsOf } from '../../src/launch/sessions.js';

const projectsFolder = path.join(os.tmpdir(), 'My Projects');
const cloneDir = path.join(os.tmpdir(), 'My Clone');

function defaultConfig() {
  return defaultConfigOf({ projectsFolder, userName: 'Ana' });
}

test('sessions run in lane order with their models and efforts', () => {
  const sessions = sessionsOf(defaultConfig());
  assert.deepEqual(
    sessions.map((session) => session.name),
    ['Orchestrator', 'Adviser', 'Worker-1', 'Worker-2', 'Worker-3', 'Reviewer'],
  );
  assert.deepEqual(sessions[0], { name: 'Orchestrator', model: 'sonnet', effort: 'medium' });
  assert.deepEqual(sessions[3], { name: 'Worker-2', model: 'opus', effort: 'medium' });
});

test('claude argv always carries --model and --effort', () => {
  const argvs = sessionsOf(defaultConfig()).map((session) => claudeArgvOf(session));
  assert.deepEqual(argvs, [
    ['claude', '--name', 'Orchestrator', '--model', 'sonnet', '--effort', 'medium'],
    ['claude', '--name', 'Adviser', '--model', 'opus', '--effort', 'medium'],
    ['claude', '--name', 'Worker-1', '--model', 'opus', '--effort', 'medium'],
    ['claude', '--name', 'Worker-2', '--model', 'opus', '--effort', 'medium'],
    ['claude', '--name', 'Worker-3', '--model', 'opus', '--effort', 'medium'],
    ['claude', '--name', 'Reviewer', '--model', 'opus', '--effort', 'medium'],
  ]);
});

test('the board command runs the page for the projects folder', () => {
  assert.deepEqual(boardCommandOf(defaultConfig(), cloneDir), {
    cwd: cloneDir,
    argv: ['node', 'server/src/board/main.js', '--projects', projectsFolder, '--open'],
  });
});
