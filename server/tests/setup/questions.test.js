import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { configPathOf } from '../../src/config/load.js';
import { configFromAnswers, launchQuestionOf, parseSetupArgs } from '../../src/setup/questions.js';

let projectsFolder;

before(async () => {
  projectsFolder = await mkdtemp(path.join(os.tmpdir(), 'factory-test-'));
});

after(async () => {
  await rm(projectsFolder, { recursive: true, force: true });
});

function enters(count) {
  return Array.from({ length: count }, () => '');
}

function dialogOf(answers) {
  const queue = [...answers];
  const dialog = { asked: [], printed: [] };
  dialog.ask = async (question) => {
    dialog.asked.push(question);
    return queue.length > 0 ? queue.shift() : null;
  };
  dialog.print = (line) => {
    dialog.printed.push(line);
  };
  return dialog;
}

async function setupWith({ argv = [], answers = [], existing = { kind: 'missing' } }) {
  const { flags } = parseSetupArgs(argv);
  const dialog = dialogOf(answers);
  const result = await configFromAnswers({
    flags,
    ask: dialog.ask,
    print: dialog.print,
    projectsFolder,
    existing,
  });
  return { result, dialog };
}

test('--yes with a user name takes the defaults', async () => {
  const { result, dialog } = await setupWith({ argv: ['--yes', '--user-name', 'Ana'] });
  assert.deepEqual(result, { config: defaultConfigOf({ projectsFolder, userName: 'Ana' }) });
  assert.deepEqual(dialog.asked, []);
});

test('--yes without a user name stops with Give your name with --user-name.', async () => {
  const { result, dialog } = await setupWith({ argv: ['--yes'] });
  assert.deepEqual(result, { stop: 'Give your name with --user-name.' });
  assert.deepEqual(dialog.asked, []);
});

test('Enter on every question takes the defaults', async () => {
  const { result } = await setupWith({ argv: ['--user-name', 'Ana'], answers: enters(10) });
  assert.deepEqual(result, { config: defaultConfigOf({ projectsFolder, userName: 'Ana' }) });
});

test("the questions come in the master's order with their defaults", async () => {
  const { dialog } = await setupWith({ answers: ['Ana', ...enters(10)] });
  assert.deepEqual(dialog.asked, [
    'Your name: ',
    'How many workers? (1-6) [3]: ',
    'Worker names, comma-separated [Worker-1, Worker-2, Worker-3]: ',
    'Model for the Orchestrator: opus, sonnet, haiku or a full model id [sonnet]: ',
    'Effort for the Orchestrator: low, medium, high, xhigh or max [medium]: ',
    'Model for the Adviser: opus, sonnet, haiku or a full model id [opus]: ',
    'Effort for the Adviser: low, medium, high, xhigh or max [medium]: ',
    'Model for the workers: opus, sonnet, haiku or a full model id [opus]: ',
    'Effort for the workers: low, medium, high, xhigh or max [medium]: ',
    'Model for the Reviewer: opus, sonnet, haiku or a full model id [opus]: ',
    'Effort for the Reviewer: low, medium, high, xhigh or max [medium]: ',
  ]);
});

test('an answer that is not valid is explained and asked again', async () => {
  const answers = [
    '',
    'Ana',
    '9',
    '3',
    'W-1, W-2',
    'W-1, W-2, W-3',
    'has space',
    'opus',
    'huge',
    'high',
    ...enters(6),
  ];
  const { result, dialog } = await setupWith({ answers });
  assert.deepEqual(dialog.printed, [
    'must be 1 to 60 characters. Try again.',
    'give a number from 1 to 6. Try again.',
    'give 3 names. Try again.',
    'use opus, sonnet, haiku or a full model id (letters, digits and . _ - [ ]). Try again.',
    'use low, medium, high, xhigh or max. Try again.',
  ]);
  const expected = defaultConfigOf({
    projectsFolder,
    userName: 'Ana',
    workers: ['W-1', 'W-2', 'W-3'],
  });
  expected.models.sessions.orchestrator = { model: 'opus', effort: 'high' };
  assert.deepEqual(result, { config: expected });
});

test('a listed word in another case is stored in lower case', async () => {
  const answers = ['Ana', '', '', 'Opus', 'High', 'SONNET', 'MAX', ...enters(4)];
  const { result } = await setupWith({ answers });
  const expected = defaultConfigOf({ projectsFolder, userName: 'Ana' });
  expected.models.sessions.orchestrator = { model: 'opus', effort: 'high' };
  expected.models.sessions.adviser = { model: 'sonnet', effort: 'max' };
  assert.deepEqual(result, { config: expected });
});

test('a full model id is kept as typed', async () => {
  const answers = ['Ana', '', '', 'claude-custom-model', '', '', '', 'opus[1m]', '', '', ''];
  const { result } = await setupWith({ answers });
  const expected = defaultConfigOf({ projectsFolder, userName: 'Ana' });
  expected.models.sessions.orchestrator.model = 'claude-custom-model';
  expected.models.sessions.workers.model = 'opus[1m]';
  assert.deepEqual(result, { config: expected });
});

test('input that ends stops setup', async () => {
  assert.deepEqual((await setupWith({ answers: [] })).result, { stop: '' });
  assert.deepEqual((await setupWith({ answers: ['Ana', '', '', 'opus'] })).result, { stop: '' });
});

test('worker names default to Worker-1..n', async () => {
  const { result, dialog } = await setupWith({
    argv: ['--user-name', 'Ana', '--workers', '2'],
    answers: enters(9),
  });
  assert.equal(dialog.asked.length, 9);
  assert.equal(dialog.asked[0], 'Worker names, comma-separated [Worker-1, Worker-2]: ');
  assert.deepEqual(result, {
    config: defaultConfigOf({ projectsFolder, userName: 'Ana', workers: ['Worker-1', 'Worker-2'] }),
  });
});

test('given names are validated', async () => {
  const { result, dialog } = await setupWith({
    argv: ['--user-name', 'Ana', '--worker-names', 'Reviewer'],
  });
  assert.deepEqual(result, { stop: 'workers[0]: must not be a role name' });
  assert.deepEqual(dialog.asked, []);
});

test('--worker-names alone sets the number of workers', async () => {
  const { result, dialog } = await setupWith({
    argv: ['--user-name', 'Ana', '--worker-names', 'W-1,W-2'],
    answers: enters(8),
  });
  assert.equal(dialog.asked.length, 8);
  assert.ok(dialog.asked.every((question) => /^(Model|Effort) for /.test(question)));
  assert.deepEqual(result, {
    config: defaultConfigOf({ projectsFolder, userName: 'Ana', workers: ['W-1', 'W-2'] }),
  });
});

test('an existing config asks nothing', async () => {
  const config = defaultConfigOf({ projectsFolder, userName: 'Ana' });
  const { result, dialog } = await setupWith({
    argv: ['--user-name', 'Other', '--workers', '2', '--worker-names', 'W-1'],
    existing: { kind: 'read', config },
  });
  assert.deepEqual(result, { config });
  assert.deepEqual(dialog.asked, []);
});

test('an invalid config stops with each error', async () => {
  const errors = ['workers: must have 1 to 6 items', 'userName: must be 1 to 60 characters'];
  const { result, dialog } = await setupWith({
    existing: { kind: 'invalid', errors },
  });
  assert.deepEqual(result, {
    stop: [...errors, `Fix ${configPathOf(projectsFolder)}, then run setup again.`].join('\n'),
  });
  assert.deepEqual(dialog.asked, []);
});

test('the launch answers map per platform', () => {
  assert.deepEqual(launchQuestionOf('win32'), {
    text: 'Where should the sessions open? 1) Windows Terminal 2) Claude Code Desktop 3) Not now ',
    answers: { 1: 'terminal', 2: 'desktop', 3: 'none' },
  });
  assert.deepEqual(launchQuestionOf('darwin'), {
    text: 'Where should the sessions open? 1) Terminal 2) tmux 3) Claude Code Desktop 4) Not now ',
    answers: { 1: 'terminal', 2: 'tmux', 3: 'desktop', 4: 'none' },
  });
  assert.deepEqual(launchQuestionOf('linux'), launchQuestionOf('darwin'));
});

test('an unknown option is refused', () => {
  assert.deepEqual(parseSetupArgs(['--frobnicate']), { stop: 'Unknown option --frobnicate.' });
  assert.deepEqual(parseSetupArgs(['Ana']), { stop: 'Unknown option Ana.' });
});

test('a bad flag value stops before the first question', async () => {
  const { result, dialog } = await setupWith({ argv: ['--user-name', 'a'.repeat(61)] });
  assert.deepEqual(result, { stop: 'userName: must be 1 to 60 characters' });
  assert.deepEqual(dialog.asked, []);
});

test('worker names of another length are refused before any question', async () => {
  const { result, dialog } = await setupWith({
    argv: ['--user-name', 'Ana', '--workers', '2', '--worker-names', 'W-1,W-2,W-3'],
  });
  assert.deepEqual(result, { stop: '--worker-names: give 2 names.' });
  assert.deepEqual(dialog.asked, []);
});

test('both forms of a value flag and the switches are read', () => {
  const projects = path.join(os.tmpdir(), 'factory-projects');
  assert.deepEqual(
    parseSetupArgs([
      '--projects',
      projects,
      '--user-name=Ana',
      '--worker-names',
      ' W-1 , W-2 ',
      '--dry-run',
    ]),
    {
      flags: {
        projects,
        userName: 'Ana',
        workers: undefined,
        workerNames: ['W-1', 'W-2'],
        yes: false,
        launch: undefined,
        dryRun: true,
      },
    },
  );
});

test('a value flag with no value is refused', () => {
  assert.deepEqual(parseSetupArgs(['--projects']), { stop: 'Give a value after --projects.' });
  assert.deepEqual(parseSetupArgs(['--user-name', '--yes']), {
    stop: 'Give a value after --user-name.',
  });
  assert.deepEqual(parseSetupArgs(['--launch=']), { stop: 'Give a value after --launch.' });
});

test('--workers takes a number from 1 to 6', () => {
  assert.deepEqual(parseSetupArgs(['--workers', '7']), {
    stop: '--workers takes a number from 1 to 6.',
  });
  assert.deepEqual(parseSetupArgs(['--workers', 'two']), {
    stop: '--workers takes a number from 1 to 6.',
  });
});

test('--launch takes none, terminal, tmux or desktop', () => {
  assert.deepEqual(parseSetupArgs(['--launch', 'dock']), {
    stop: '--launch takes none, terminal, tmux or desktop.',
  });
  assert.equal(parseSetupArgs(['--launch', 'tmux']).flags.launch, 'tmux');
});
