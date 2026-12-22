import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { desktopOpenOf, desktopStepsOf } from '../../src/launch/desktop.js';

const projectsFolder = path.join(os.tmpdir(), 'My Projects');

function defaultConfig() {
  return defaultConfigOf({ projectsFolder, userName: 'Ana' });
}

test('desktop steps name every session with its model and effort', () => {
  assert.deepEqual(desktopStepsOf(defaultConfig(), 'win32'), [
    `1. Claude Code Desktop opens on ${projectsFolder}. If it does not, open it and pick that folder.`,
    `2. For each further session press Ctrl+N and pick ${projectsFolder}.`,
    '3. Rename each session by clicking its title, exactly: Orchestrator, Adviser, Worker-1, Worker-2, Worker-3, Reviewer',
    '4. Pick each session\'s model and effort in the model picker:',
    '   Orchestrator: sonnet, medium',
    '   Adviser: opus, medium',
    '   Worker-1: opus, medium',
    '   Worker-2: opus, medium',
    '   Worker-3: opus, medium',
    '   Reviewer: opus, medium',
    '5. Accept the folder trust prompt once.',
    '6. In the Orchestrator type /factory',
    `7. For the Board page run this in the software-factory folder: npm run page -- --projects "${projectsFolder}" --open`,
  ]);
  assert.equal(
    desktopStepsOf(defaultConfig(), 'darwin')[1],
    `2. For each further session press Cmd+N and pick ${projectsFolder}.`,
  );
});

test('desktop opens on the projects folder', () => {
  assert.deepEqual(desktopOpenOf(defaultConfig()), {
    cwd: projectsFolder,
    argv: ['claude', '--desktop'],
  });
});
