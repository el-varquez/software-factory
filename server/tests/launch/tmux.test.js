import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { boardCommandOf, sessionsOf } from '../../src/launch/sessions.js';
import { tmuxCommandsOf } from '../../src/launch/tmux.js';

const WINDOW = 'software-factory:sessions';
const LAYOUT = ['select-layout', '-t', WINDOW, 'main-vertical'];
const SESSION_NAMES = ['Orchestrator', 'Adviser', 'Worker-1', 'Worker-2', 'Worker-3', 'Reviewer'];
const FURTHER_NAMES = SESSION_NAMES.slice(1);

const projectsFolder = path.join(os.tmpdir(), 'My Projects');
const cloneDir = path.join(os.tmpdir(), 'My Clone');

function defaultConfig(folder = projectsFolder) {
  return defaultConfigOf({ projectsFolder: folder, userName: 'Ana' });
}

function commandsFor(config) {
  return tmuxCommandsOf(sessionsOf(config), {
    projectsFolder: config.projectsFolder,
    board: boardCommandOf(config, cloneDir),
  });
}

function titleOf(name) {
  return ['select-pane', '-t', WINDOW, '-T', name];
}

function isPaneMaker(argv) {
  return argv[0] === 'new-session' || argv[0] === 'split-window';
}

function paneLinesOf(commands) {
  return commands.filter(isPaneMaker).map((argv) => argv.at(-1));
}

test('the first tmux command makes a detached session in the projects folder', () => {
  assert.deepEqual(commandsFor(defaultConfig())[0], [
    'new-session', '-d', '-s', 'software-factory', '-n', 'sessions', '-x', '200', '-y', '60',
    '-c', projectsFolder, '-e', 'FACTORY_LANE=Orchestrator',
    'claude --name Orchestrator --model sonnet --effort medium',
  ]);
});

test('every pane carries FACTORY_LANE with -e', () => {
  const panes = commandsFor(defaultConfig()).filter(isPaneMaker);
  assert.deepEqual(
    panes.map((argv) => argv[argv.indexOf('-e') + 1]),
    SESSION_NAMES.map((name) => `FACTORY_LANE=${name}`),
  );
});

test('panes are titled with the session names', () => {
  const commands = commandsFor(defaultConfig());
  const titles = commands.flatMap((argv, index) => (isPaneMaker(argv) ? [commands[index + 1]] : []));
  assert.deepEqual(titles, SESSION_NAMES.map(titleOf));
});

test('every split is followed by a new layout, so the next one has room', () => {
  const commands = commandsFor(defaultConfig());
  const afterSplits = commands.flatMap((argv, index) =>
    argv[0] === 'split-window' ? [commands.slice(index + 1, index + 3)] : [],
  );
  assert.deepEqual(afterSplits, FURTHER_NAMES.map((name) => [titleOf(name), LAYOUT]));
});

test('the layout is main-vertical with a 70% main pane', () => {
  const commands = commandsFor(defaultConfig());
  const widthAt = commands.findIndex((argv) => argv[0] === 'set-window-option');
  assert.deepEqual(commands[widthAt], ['set-window-option', '-t', WINDOW, 'main-pane-width', '70%']);
  assert.deepEqual(commands[widthAt + 1], LAYOUT);
  assert.equal(commands.findLastIndex((argv) => argv[0] === 'select-layout'), widthAt + 1);
});

test('the board window runs the page', () => {
  const commands = commandsFor(defaultConfig());
  assert.deepEqual(commands.at(-2), [
    'new-window', '-d', '-t', 'software-factory', '-n', 'board', '-c', cloneDir,
    `node server/src/board/main.js --projects '${projectsFolder}' --open`,
  ]);
  assert.deepEqual(commands.at(-1), ['select-window', '-t', WINDOW]);
});

test('a model with brackets is quoted for the shell', () => {
  const sessions = [
    { name: 'Adviser', model: 'opus', effort: 'medium' },
    { name: 'Worker-1', model: 'opus[1m]', effort: 'medium' },
  ];
  const commands = tmuxCommandsOf(sessions, {
    projectsFolder,
    board: boardCommandOf(defaultConfig(), cloneDir),
  });
  assert.deepEqual(paneLinesOf(commands), [
    'claude --name Adviser --model opus --effort medium',
    "claude --name Worker-1 --model 'opus[1m]' --effort medium",
  ]);
});

test('every session carries its model and effort', () => {
  const commands = commandsFor(defaultConfig());
  assert.deepEqual(paneLinesOf(commands), [
    'claude --name Orchestrator --model sonnet --effort medium',
    'claude --name Adviser --model opus --effort medium',
    'claude --name Worker-1 --model opus --effort medium',
    'claude --name Worker-2 --model opus --effort medium',
    'claude --name Worker-3 --model opus --effort medium',
    'claude --name Reviewer --model opus --effort medium',
  ]);
  assert.deepEqual(commands.flat().filter((word) => word.includes('CLAUDE_CODE_EFFORT_LEVEL')), []);
});

test('quotes survive a path with a space and an apostrophe', () => {
  const folder = path.join(os.tmpdir(), "Ana's Projects");
  const commands = commandsFor(defaultConfig(folder));
  const quotedFolder = `'${path.join(os.tmpdir(), 'Ana')}'\\''s Projects'`;
  assert.equal(
    commands.at(-2).at(-1),
    `node server/src/board/main.js --projects ${quotedFolder} --open`,
  );
  assert.equal(commands[0][commands[0].indexOf('-c') + 1], folder);
});
