import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { depsOf, runSetup } from '../../src/setup/run.js';
import { launchQuestionOf, projectsFolderQuestion } from '../../src/setup/questions.js';
import { createProcesses } from '../../src/setup/processes.js';
import { assertFakeToolchain, testEnvOf } from './fixtures/env.js';

const STOP_LINE = 'Setup stopped. Nothing was written to the projects folder.';
const MARKETPLACE = 'anthropics/claude-plugins-official';
const GIT_NAME = 'Ana & "Co" %PATH%';
const CLAUDE_MESSAGE = 'Claude Code is not signed in. Run claude auth login, then npm run setup again.';
const GH_MESSAGE = 'The GitHub CLI is not signed in. Run gh auth login, then npm run setup again.';
const NO_SIGN_IN_VARS = { FAKE_CLAUDE_SIGNED_IN: '0', FAKE_GH_SIGNED_IN: '0', FAKE_PLUGINS: '' };
const CONFIG_ANSWERS = Array.from({ length: 10 }, () => '');
const READ_ONLY_CALLS = [
  'claude --version',
  'gh --version',
  'claude auth status',
  'gh auth status',
  'claude plugin list --json',
];
const IS_WINDOWS = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

const roots = [];

after(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

async function sandboxOf({ vars = {}, gitIdentity = true } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ana-setup-'));
  roots.push(root);
  const projects = path.join(root, 'My Projects');
  await mkdir(projects);
  const built = await testEnvOf({ root, vars, gitIdentity });
  return { ...built, root, projects };
}

async function setupIn(box, argv, { answers = [], runInTerminal, isTerminal = true }) {
  const lines = [];
  const events = [];
  const questions = [];
  const remaining = [...answers];
  const ask = async (question) => {
    questions.push(question);
    events.push(`ask:${question}`);
    return remaining.length === 0 ? null : remaining.shift();
  };
  const deps = {
    ...depsOf({ env: box.env, platform: process.platform }),
    ask,
    print: (line) => {
      lines.push(line);
      events.push(`print:${line}`);
    },
    isTerminal,
  };
  if (runInTerminal !== undefined) {
    deps.runInTerminal = runInTerminal;
  }
  const code = await runSetup(argv, deps);
  return { code, lines, questions, events, output: `${lines.join('\n')}\n` };
}

async function callsOf(state) {
  const text = await readFile(path.join(state, 'calls.log'), 'utf8');
  return text.split(/\r?\n/).filter((line) => line !== '');
}

function fixLinesOf(calls) {
  return calls.filter(
    (line) =>
      line === 'claude auth login' ||
      line === 'gh auth login' ||
      line.startsWith('claude plugin install '),
  );
}

async function gitValueOf(env, key) {
  const processes = createProcesses({ env, platform: process.platform });
  const { code, stdout } = await processes.run('git', ['config', '--get', key], { cwd: env.FAKE_STATE });
  assert.equal(code, 0, `git config --get ${key} exited ${code}`);
  return stdout.replace(/\r?\n$/, '');
}

function countOf(lines, line) {
  return lines.filter((candidate) => candidate === line).length;
}

async function isFile(target) {
  return stat(target).then(
    (info) => info.isFile(),
    () => false,
  );
}

function launchKeyOf(target) {
  const [key] = Object.entries(launchQuestionOf(process.platform).answers).find(
    ([, value]) => value === target,
  );
  return key;
}

describe('setup fixes and questions', { concurrency: 4 }, () => {
  test('the fixes run on a yes and setup goes on', async () => {
    const box = await sandboxOf({ gitIdentity: false, vars: NO_SIGN_IN_VARS });
    await assertFakeToolchain(box.env);
    const answers = [
      'y',
      'y',
      'y',
      'y',
      GIT_NAME,
      'y',
      'ana@example.com',
      'y',
      'Ana',
      ...CONFIG_ANSWERS,
    ];
    const result = await setupIn(box, ['--projects', box.projects, '--launch', 'none'], { answers });
    assert.equal(result.code, 0, result.output);
    const fixes = fixLinesOf(await callsOf(box.state));
    assert.deepEqual(
      fixes,
      [
        'claude auth login',
        'gh auth login',
        `claude plugin install superpowers --marketplace ${MARKETPLACE}`,
        `claude plugin install mattpocock-skills --marketplace ${MARKETPLACE}`,
      ],
      result.output,
    );
    assert.equal(await gitValueOf(box.env, 'user.name'), GIT_NAME);
    assert.equal(await gitValueOf(box.env, 'user.email'), 'ana@example.com');
    assert.equal(await isFile(path.join(box.projects, '.factory', 'config.json')), true);
    assert.deepEqual(await readdir(box.home), []);
  });

  test("a no stops setup with that miss's message", async () => {
    const box = await sandboxOf({ vars: NO_SIGN_IN_VARS });
    await assertFakeToolchain(box.env);
    const result = await setupIn(box, ['--projects', box.projects, '--launch', 'none'], {
      answers: ['y', 'n'],
    });
    assert.equal(result.code, 1, result.output);
    assert.ok(result.lines.includes(GH_MESSAGE), result.output);
    assert.equal(countOf(result.lines, STOP_LINE), 1, result.output);
    assert.equal(result.questions.length, 2, result.output);
    const fixes = fixLinesOf(await callsOf(box.state));
    assert.deepEqual(fixes, ['claude auth login'], result.output);
    assert.equal(await gitValueOf(box.env, 'user.name'), 'Ana');
    assert.deepEqual(await readdir(box.projects), [], result.output);
  });

  test('a fix that fails stops setup', async () => {
    const box = await sandboxOf({ vars: { ...NO_SIGN_IN_VARS, FAKE_FAIL: 'claude auth login' } });
    await assertFakeToolchain(box.env);
    const result = await setupIn(box, ['--projects', box.projects, '--launch', 'none'], {
      answers: ['y', 'y'],
    });
    assert.equal(result.code, 1, result.output);
    assert.ok(result.lines.includes(CLAUDE_MESSAGE), result.output);
    assert.equal(countOf(result.lines, STOP_LINE), 1, result.output);
    assert.equal(result.questions.length, 1, result.output);
    const calls = await callsOf(box.state);
    assert.equal(calls.includes('gh auth login'), false, calls.join('\n'));
  });

  test('a miss that is still there after the fixes stops setup with no second offer', async () => {
    const box = await sandboxOf({ vars: { FAKE_CLAUDE_SIGNED_IN: '0' } });
    await assertFakeToolchain(box.env);
    const result = await setupIn(box, ['--projects', box.projects, '--launch', 'none'], {
      answers: ['y', 'y'],
      runInTerminal: async () => 0,
    });
    assert.equal(result.code, 1, result.output);
    assert.equal(result.questions.length, 1, result.output);
    assert.ok(result.lines.includes(CLAUDE_MESSAGE), result.output);
    assert.equal(countOf(result.lines, STOP_LINE), 1, result.output);
  });

  test('--yes, --dry-run and a pipe offer nothing', async () => {
    const box = await sandboxOf({ gitIdentity: false, vars: NO_SIGN_IN_VARS });
    await assertFakeToolchain(box.env);
    const answers = ['y', 'y', 'y', 'y', 'Ana', 'y'];
    const cases = [
      { argv: ['--projects', box.projects, '--yes', '--user-name', 'Ana'], isTerminal: true },
      { argv: ['--projects', box.projects, '--user-name', 'Ana', '--dry-run'], isTerminal: true },
      { argv: ['--projects', box.projects, '--user-name', 'Ana'], isTerminal: false },
    ];
    for (const { argv, isTerminal } of cases) {
      const result = await setupIn(box, argv, { answers: [...answers], isTerminal });
      assert.equal(result.code, 1, result.output);
      assert.equal(result.questions.length, 0, result.output);
      assert.equal(countOf(result.lines, STOP_LINE), 1, result.output);
    }
    for (const call of await callsOf(box.state)) {
      assert.ok(READ_ONLY_CALLS.includes(call), call);
    }
    assert.equal(await readFile(box.gitConfig, 'utf8'), '');
  });

  test('--yes asks nothing, the launch question included', async () => {
    const box = await sandboxOf();
    await assertFakeToolchain(box.env);
    const result = await setupIn(box, ['--projects', box.projects, '--yes', '--user-name', 'Ana'], {
      isTerminal: true,
    });
    assert.equal(result.code, 0, result.output);
    assert.deepEqual(result.questions, [], result.output);
    assert.equal(await isFile(path.join(box.projects, '.factory', 'config.json')), true);
    const calls = await callsOf(box.state);
    assert.equal(calls.some((call) => call.includes('--desktop')), false, calls.join('\n'));
  });

  test('what already works is never touched', async () => {
    const box = await sandboxOf();
    await writeFile(box.gitConfig, '[user]\n  name = Ana\n');
    await assertFakeToolchain(box.env);
    const result = await setupIn(box, ['--projects', box.projects, '--user-name', 'Ana', '--launch', 'none'], {
      answers: ['ana@example.com', 'y', ...CONFIG_ANSWERS],
    });
    assert.equal(result.code, 0, result.output);
    assert.equal(result.questions[0], 'Your email for git commits: ', result.output);
    assert.equal(
      result.questions[1],
      'Run it now? git config --global user.email "ana@example.com" [y/N] ',
      result.output,
    );
    assert.equal(result.questions.length, CONFIG_ANSWERS.length + 2, result.output);
    assert.deepEqual(fixLinesOf(await callsOf(box.state)), [], result.output);
    assert.equal(await gitValueOf(box.env, 'user.name'), 'Ana');
    assert.equal(await gitValueOf(box.env, 'user.email'), 'ana@example.com');
  });

  test('the projects folder is asked for when no flag gives it', async () => {
    const box = await sandboxOf();
    const result = await setupIn(box, ['--user-name', 'Ana', '--launch', 'none'], {
      answers: ['', `${box.projects}${path.sep}`, ...CONFIG_ANSWERS],
    });
    assert.equal(result.code, 0, result.output);
    assert.ok(result.lines.includes('Type a folder. Try again.'), result.output);
    assert.equal(result.questions[0], projectsFolderQuestion, result.output);
    assert.equal(await isFile(path.join(box.projects, '.factory', 'config.json')), true);
    const saved = JSON.parse(await readFile(path.join(box.projects, '.factory', 'config.json'), 'utf8'));
    assert.equal(saved.projectsFolder, box.projects, result.output);
  });

  test(
    'the launch question comes last, and not now opens nothing',
    { skip: !IS_WINDOWS && !IS_MAC },
    async () => {
      const box = await sandboxOf();
      const notNow = launchKeyOf('none');
      const { choices, text } = launchTextOf();
      const result = await setupIn(box, ['--projects', box.projects, '--user-name', 'Ana'], {
        answers: [...CONFIG_ANSWERS, 'x', notNow],
      });
      assert.equal(result.code, 0, result.output);
      assert.ok(result.lines.includes(`Type ${choices}. Try again.`), result.output);
      const lastWritten = result.events.findLastIndex((event) => event.startsWith('print:Wrote '));
      assert.ok(lastWritten !== -1, result.output);
      assert.ok(result.events.indexOf(`ask:${text}`) > lastWritten, result.output);
      const calls = await callsOf(box.state);
      assert.equal(calls.some((call) => call.includes('--desktop')), false, calls.join('\n'));
    },
  );

  test(
    'input that ends at the launch question leaves setup done',
    { skip: !IS_WINDOWS && !IS_MAC },
    async () => {
      const box = await sandboxOf();
      const result = await setupIn(box, ['--projects', box.projects, '--user-name', 'Ana'], {
        answers: [...CONFIG_ANSWERS],
      });
      assert.equal(result.code, 0, result.output);
      assert.equal(countOf(result.lines, STOP_LINE), 0, result.output);
    },
  );
});

function launchTextOf() {
  const question = launchQuestionOf(process.platform);
  return { text: question.text, choices: Object.keys(question.answers).join(', ') };
}
