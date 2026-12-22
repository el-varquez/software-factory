import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { boardCommandOf, sessionsOf } from '../../src/launch/sessions.js';
import { appleQuote, appleScriptLinesOf } from '../../src/launch/mac-terminal.js';

const SESSION_NAMES = ['Orchestrator', 'Adviser', 'Worker-1', 'Worker-2', 'Worker-3', 'Reviewer'];

const projectsFolder = path.join(os.tmpdir(), 'My Projects');
const cloneDir = path.join(os.tmpdir(), 'My Clone');

function defaultConfig(folder = projectsFolder) {
  return defaultConfigOf({ projectsFolder: folder, userName: 'Ana' });
}

function linesOf(config) {
  return appleScriptLinesOf(sessionsOf(config), {
    projectsFolder: config.projectsFolder,
    board: boardCommandOf(config, cloneDir),
  });
}

function tellLineOf(shellText) {
  return `tell application "Terminal" to do script "${appleQuote(shellText)}"`;
}

function sessionLineOf(name, claudeLine) {
  return tellLineOf(`cd '${projectsFolder}' && FACTORY_LANE=${name} ${claudeLine}`);
}

function laneOf(line) {
  return line.match(/FACTORY_LANE=(\S+)/)[1];
}

test('each AppleScript line cds into the folder and starts one session', () => {
  const lines = linesOf(defaultConfig());
  assert.equal(lines.length, 7);
  assert.deepEqual(lines.slice(0, 6).map(laneOf), SESSION_NAMES);
  assert.equal(
    lines[0],
    sessionLineOf('Orchestrator', 'claude --name Orchestrator --model sonnet --effort medium'),
  );
  assert.equal(
    lines[6],
    tellLineOf(`cd '${cloneDir}' && node server/src/board/main.js --projects '${projectsFolder}' --open`),
  );
});

test('AppleScript quoting escapes double quotes and backslashes', () => {
  assert.equal(appleQuote('say "hi"'), 'say \\"hi\\"');
  assert.equal(appleQuote('a\\b'), 'a\\\\b');
  assert.equal(appleQuote('\\"'), '\\\\\\"');
});

test('a model with brackets is quoted for the shell', () => {
  const sessions = [
    { name: 'Adviser', model: 'opus', effort: 'medium' },
    { name: 'Worker-1', model: 'opus[1m]', effort: 'medium' },
  ];
  const lines = appleScriptLinesOf(sessions, {
    projectsFolder,
    board: boardCommandOf(defaultConfig(), cloneDir),
  });
  assert.deepEqual(lines.slice(0, 2), [
    sessionLineOf('Adviser', 'claude --name Adviser --model opus --effort medium'),
    sessionLineOf('Worker-1', "claude --name Worker-1 --model 'opus[1m]' --effort medium"),
  ]);
});

test('every session carries its model and effort', () => {
  const lines = linesOf(defaultConfig());
  assert.deepEqual(lines.slice(0, 6), [
    sessionLineOf('Orchestrator', 'claude --name Orchestrator --model sonnet --effort medium'),
    sessionLineOf('Adviser', 'claude --name Adviser --model opus --effort medium'),
    sessionLineOf('Worker-1', 'claude --name Worker-1 --model opus --effort medium'),
    sessionLineOf('Worker-2', 'claude --name Worker-2 --model opus --effort medium'),
    sessionLineOf('Worker-3', 'claude --name Worker-3 --model opus --effort medium'),
    sessionLineOf('Reviewer', 'claude --name Reviewer --model opus --effort medium'),
  ]);
  assert.deepEqual(lines.filter((line) => line.includes('CLAUDE_CODE_EFFORT_LEVEL')), []);
});

test('quotes survive a path with a space and an apostrophe', () => {
  const lines = linesOf(defaultConfig(path.join(os.tmpdir(), "Ana's Projects")));
  const quotedFolder = `'${path.join(os.tmpdir(), 'Ana')}'\\''s Projects'`;
  assert.equal(
    lines[0],
    tellLineOf(`cd ${quotedFolder} && FACTORY_LANE=Orchestrator claude --name Orchestrator --model sonnet --effort medium`),
  );
  assert.equal(
    lines[6],
    tellLineOf(`cd '${cloneDir}' && node server/src/board/main.js --projects ${quotedFolder} --open`),
  );
  assert.ok(lines[6].includes(String.raw`'\\''s Projects'`));
});
