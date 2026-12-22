import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { boardCommandOf, sessionsOf } from '../../src/launch/sessions.js';
import {
  splitSizesOf,
  windowsPathProblemOf,
  windowsTerminalLineOf,
} from '../../src/launch/windows-terminal.js';

const projectsFolder = path.join(os.tmpdir(), 'My Projects');
const cloneDir = path.join(os.tmpdir(), 'My Clone');
const sessionNames = ['Orchestrator', 'Adviser', 'Worker-1', 'Worker-2', 'Worker-3', 'Reviewer'];
const pathProblem = 'On Windows the projects folder path cannot contain " or ;.';

function windowsPathOf(folder) {
  return folder.replaceAll('/', '\\');
}

function lineFor(folder) {
  const config = defaultConfigOf({ projectsFolder: folder, userName: 'Ana' });
  return windowsTerminalLineOf(sessionsOf(config), {
    projectsFolder: folder,
    board: boardCommandOf(config, cloneDir),
  });
}

function titlesOf(line) {
  return [...line.matchAll(/--title (\S+)/g)].map((match) => match[1]);
}

function expectedBoardTab(folder) {
  const projects = windowsPathOf(folder);
  const clone = windowsPathOf(cloneDir);
  return `nt --title Board --suppressApplicationTitle -d "${clone}" cmd.exe /s /k "node server\\src\\board\\main.js --projects \\"${projects}\\" --open"`;
}

test('three workers give the live split sizes', () => {
  assert.deepEqual(splitSizesOf(5), [0.8, 0.75, 0.6667, 0.5]);
  assert.deepEqual(splitSizesOf(3), [0.6667, 0.5]);
  const sizes = splitSizesOf(8);
  assert.equal(sizes.length, 7);
  assert.equal(sizes.at(-1), 0.5);
});

test('each session pane sets FACTORY_LANE and its name', () => {
  const line = lineFor(projectsFolder);
  for (const name of sessionNames) {
    assert.ok(line.includes(`set FACTORY_LANE=${name}&& claude --name ${name}`), name);
  }
});

test('every session carries its model and effort', () => {
  const line = lineFor(projectsFolder);
  assert.ok(line.includes('claude --name Orchestrator --model sonnet --effort medium'));
  assert.ok(line.includes('claude --name Worker-1 --model opus --effort medium'));
  assert.ok(!line.includes('CLAUDE_CODE_EFFORT_LEVEL'));
});

test('the first two panes have the exact form', () => {
  const folder = windowsPathOf(projectsFolder);
  const [orchestrator, adviser] = lineFor(projectsFolder).split(' ; ');
  assert.deepEqual([orchestrator, adviser], [
    `-w new --title Orchestrator --suppressApplicationTitle -d "${folder}" cmd.exe /s /k "set FACTORY_LANE=Orchestrator&& claude --name Orchestrator --model sonnet --effort medium"`,
    `sp -V -s 0.3 --title Adviser --suppressApplicationTitle -d "${folder}" cmd.exe /s /k "set FACTORY_LANE=Adviser&& claude --name Adviser --model opus --effort medium"`,
  ]);
});

test('the right column holds the others top to bottom', () => {
  const line = lineFor(projectsFolder);
  assert.deepEqual(titlesOf(line), [...sessionNames, 'Board']);
  const subcommands = line.split(' ; ');
  const expectedStarts = [
    'sp -V -s 0.3',
    'sp -H -s 0.8',
    'sp -H -s 0.75',
    'sp -H -s 0.6667',
    'sp -H -s 0.5',
  ];
  expectedStarts.forEach((start, index) => {
    assert.ok(subcommands[index + 1].startsWith(`${start} `), start);
  });
});

test('a projects folder with a space stays inside one -d quote', () => {
  const line = lineFor(projectsFolder);
  const quoted = `-d "${windowsPathOf(projectsFolder)}"`;
  assert.equal(line.split(quoted).length - 1, 6);
});

test('the board tab runs the page with --projects and --open, then focuses the first tab', () => {
  const line = lineFor(projectsFolder);
  assert.ok(line.endsWith(` ; ${expectedBoardTab(projectsFolder)} ; ft -t 0`));
});

test('a folder name with an ampersand stays quoted in the board tab', () => {
  const folder = path.join(os.tmpdir(), 'R&D Projects');
  const line = lineFor(folder);
  assert.ok(line.includes(`--projects \\"${windowsPathOf(folder)}\\" --open`));
});

test('a trailing backslash is dropped from the projects folder', () => {
  assert.equal(lineFor(`${projectsFolder}\\`), lineFor(projectsFolder));
});

test('a path with a quote or a semicolon is refused', () => {
  assert.equal(windowsPathProblemOf(path.join(os.tmpdir(), 'My "Projects"')), pathProblem);
  assert.equal(windowsPathProblemOf(path.join(os.tmpdir(), 'My;Projects')), pathProblem);
  assert.equal(windowsPathProblemOf(projectsFolder), null);
});
