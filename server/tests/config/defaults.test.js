import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';

let projectsFolder;

before(async () => {
  projectsFolder = await mkdtemp(path.join(os.tmpdir(), 'factory-test-'));
});

after(async () => {
  await rm(projectsFolder, { recursive: true, force: true });
});

test('defaults hold every documented key and value', () => {
  assert.deepEqual(defaultConfigOf({ projectsFolder, userName: 'Ana' }), {
    version: 1,
    userName: 'Ana',
    projectsFolder,
    plansFolder: path.join(projectsFolder, 'plans'),
    mainBranch: 'main',
    workers: ['Worker-1', 'Worker-2', 'Worker-3'],
    models: {
      sessions: {
        orchestrator: { model: 'sonnet', effort: 'medium' },
        adviser: { model: 'opus', effort: 'medium' },
        workers: { model: 'opus', effort: 'medium' },
        reviewer: { model: 'opus', effort: 'medium' },
      },
      planBuilder: 'sonnet',
      planBuilderCritical: 'opus',
      builder: 'haiku',
      builderEffort: 'xhigh',
      builderFix: 'sonnet',
      reviewer: 'sonnet',
      docsReviewer: 'haiku',
      lookup: 'sonnet',
    },
    critical: [
      'money or other figures people rely on could come out wrong',
      'data could be lost, overwritten or filed in the wrong place',
      'a secret or private data could leak',
      'something live (a deploy, an automation, a form) could break',
      'the spec and the plan disagree, or are silent where there is no safe default',
    ],
    board: { port: 4317, repos: [] },
  });
});
