import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { targetsOf } from '../../src/launch/run.js';
import { createProcesses } from '../../src/setup/processes.js';
import { testEnvOf } from './fixtures/env.js';

const MAIN_PATH = path.join(import.meta.dirname, '..', '..', 'src', 'setup', 'main.js');
const IS_WINDOWS = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const TIMEOUT_MS = 60000;
const STOP_LINE = 'Setup stopped. Nothing was written to the projects folder.';
const WRITING_STOP_LINE = 'Setup stopped while writing. Run npm run setup again to finish.';
const YES_ARGS = ['--yes', '--user-name', 'Ana', '--launch', 'none'];
const READ_ONLY_CALLS = [
  'claude --version',
  'gh --version',
  'claude auth status',
  'gh auth status',
  'claude plugin list --json',
];
const FILE_LINE = /^(Wrote |Unchanged |Kept your old copy)/;
const EXPECTED_FILES = [
  'CLAUDE.md',
  '.claude/settings.json',
  '.claude/factory/factory.md',
  '.claude/factory/sessions.md',
  '.claude/factory/workflow.md',
  '.claude/factory/critical.md',
  '.claude/factory/subagents.md',
  '.claude/agents/plan-builder.md',
  '.claude/agents/builder.md',
  '.claude/agents/pr-reviewer.md',
  '.factory/config.json',
  '.factory/status.json',
  '.claude/skills/software-factory-board/.claude-plugin/plugin.json',
];
const EXPECTED_FOLDERS = ['.factory/lanes', 'plans'];
const MISSING_PLUGIN_LINE =
  'The mattpocock-skills plugin is not installed. Run claude plugin install mattpocock-skills --marketplace anthropics/claude-plugins-official, then npm run setup again.';

const roots = [];

after(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
});

async function sandboxOf({ vars = {}, gitIdentity = true } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ana-setup-'));
  roots.push(root);
  const projects = path.join(root, 'My Projects');
  await mkdir(projects);
  const { env, home, state, gitConfig } = await testEnvOf({ root, vars, gitIdentity });
  return { root, projects, env, home, state, gitConfig };
}

function runSetupOf(args, { env, cwd }) {
  return new Promise((resolve) => {
    const options = { env, cwd, timeout: TIMEOUT_MS, windowsHide: true };
    const child = execFile(process.execPath, [MAIN_PATH, ...args], options, (error, stdout, stderr) => {
      resolve({ code: error ? codeOf(error) : 0, stdout, stderr });
    });
    child.stdin.end();
  });
}

function codeOf(error) {
  return Number.isInteger(error.code) ? error.code : -1;
}

function outputOf({ stdout, stderr }) {
  return `stdout:\n${stdout}\nstderr:\n${stderr}`;
}

function linesOf(text) {
  return text.split(/\r?\n/);
}

function countOf(lines, line) {
  return lines.filter((candidate) => candidate === line).length;
}

function pathOf(folder, relative) {
  return path.join(folder, ...relative.split('/'));
}

function forwardSlashesOf(filePath) {
  return filePath.split(path.sep).join('/');
}

function boardLinesOf(projects) {
  return [
    'Board: in the Orchestrator session type /factory.',
    `Board page: npm run page -- --projects "${projects}" --open.`,
    `Terminal board: npm run board -- --projects "${projects}".`,
    `The first session in ${projects} asks you to trust the folder: accept it, or the rules, agents and Board do not load.`,
  ];
}

async function exists(target) {
  return stat(target).then(
    () => true,
    () => false,
  );
}

async function writeIn(folder, relative, content) {
  const target = pathOf(folder, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content);
}

async function treeOf(folder) {
  const relatives = (await readdir(folder, { recursive: true })).sort();
  const entries = await Promise.all(
    relatives.map(async (relative) => {
      const target = path.join(folder, relative);
      const info = await stat(target);
      const content = info.isFile() ? (await readFile(target)).toString('base64') : 'folder';
      return [relative, content];
    }),
  );
  return Object.fromEntries(entries);
}

async function callsOf(state) {
  const text = await readFile(path.join(state, 'calls.log'), 'utf8');
  return text.split(/\r?\n/).filter((line) => line !== '');
}

function sameFolder(saved, folder) {
  return realpathSync.native(saved) === realpathSync.native(folder);
}

describe('setup end to end', { concurrency: 4 }, () => {
  test('setup into an empty folder writes the planned files and prints the Board lines', async () => {
    const box = await sandboxOf();
    const result = await runSetupOf(['--projects', box.projects, ...YES_ARGS], box);
    assert.equal(result.code, 0, outputOf(result));
    for (const relative of EXPECTED_FILES) {
      assert.equal((await stat(pathOf(box.projects, relative))).isFile(), true, relative);
    }
    for (const relative of EXPECTED_FOLDERS) {
      assert.equal((await stat(pathOf(box.projects, relative))).isDirectory(), true, relative);
    }
    const settings = JSON.parse(await readFile(pathOf(box.projects, '.claude/settings.json'), 'utf8'));
    assert.equal(settings.env.FACTORY_DIR, forwardSlashesOf(path.join(box.projects, '.factory')));
    const lines = linesOf(result.stdout);
    for (const line of boardLinesOf(box.projects)) {
      assert.ok(lines.includes(line), `${line}\n${outputOf(result)}`);
    }
  });

  test('setup leaves the fake home and the git config untouched', async () => {
    const box = await sandboxOf();
    const gitBefore = await readFile(box.gitConfig, 'utf8');
    const result = await runSetupOf(['--projects', box.projects, ...YES_ARGS], box);
    assert.equal(result.code, 0, outputOf(result));
    assert.deepEqual(await readdir(box.home), [], outputOf(result));
    assert.equal(await readFile(box.gitConfig, 'utf8'), gitBefore);
    const calls = await callsOf(box.state);
    for (const call of calls) {
      assert.ok(READ_ONLY_CALLS.includes(call), `${call}\n${outputOf(result)}`);
    }
  });

  test('a second run writes nothing and backs up nothing', async () => {
    const box = await sandboxOf();
    const args = ['--projects', box.projects, ...YES_ARGS];
    assert.equal((await runSetupOf(args, box)).code, 0);
    const before = await treeOf(box.projects);
    const second = await runSetupOf(args, box);
    assert.equal(second.code, 0, outputOf(second));
    const fileLines = linesOf(second.stdout).filter((line) => FILE_LINE.test(line));
    assert.ok(fileLines.length > 0, outputOf(second));
    assert.deepEqual(
      fileLines.filter((line) => !line.startsWith('Unchanged ')),
      [],
      outputOf(second),
    );
    assert.equal(await exists(path.join(box.projects, '.factory', 'backups')), false);
    assert.deepEqual(await treeOf(box.projects), before);
  });

  test('an edited agent is backed up on the next run', async () => {
    const box = await sandboxOf();
    const args = ['--projects', box.projects, ...YES_ARGS];
    assert.equal((await runSetupOf(args, box)).code, 0);
    const agent = pathOf(box.projects, '.claude/agents/builder.md');
    const shipped = await readFile(agent, 'utf8');
    await writeFile(agent, 'My edit\n');
    const result = await runSetupOf(args, box);
    assert.equal(result.code, 0, outputOf(result));
    const backups = path.join(box.projects, '.factory', 'backups');
    const stamps = await readdir(backups);
    assert.equal(stamps.length, 1, outputOf(result));
    const backupPath = path.join(backups, stamps[0], '.claude', 'agents', 'builder.md');
    assert.ok(linesOf(result.stdout).includes(`Kept your old copy as ${backupPath}`), outputOf(result));
    assert.equal(await readFile(backupPath, 'utf8'), 'My edit\n');
    assert.equal(await readFile(agent, 'utf8'), shipped);
  });

  test('an edited config re-renders', async () => {
    const box = await sandboxOf();
    const args = ['--projects', box.projects, ...YES_ARGS];
    assert.equal((await runSetupOf(args, box)).code, 0);
    const configPath = pathOf(box.projects, '.factory/config.json');
    const config = JSON.parse(await readFile(configPath, 'utf8'));
    config.workers = ['Worker-4', 'Worker-5'];
    const edited = `${JSON.stringify(config, null, 2)}\n`;
    await writeFile(configPath, edited);
    const result = await runSetupOf(args, box);
    assert.equal(result.code, 0, outputOf(result));
    assert.equal(await readFile(configPath, 'utf8'), edited);
    const sessions = await readFile(pathOf(box.projects, '.claude/factory/sessions.md'), 'utf8');
    assert.ok(sessions.includes('Worker-4'), sessions);
    assert.ok(sessions.includes('Worker-5'), sessions);
  });

  test('an invalid settings.json stops setup and writes nothing', async () => {
    const box = await sandboxOf();
    await writeIn(box.projects, '.claude/settings.json', '[]\n');
    const before = await treeOf(box.projects);
    const result = await runSetupOf(['--projects', box.projects, ...YES_ARGS], box);
    const settingsPath = pathOf(box.projects, '.claude/settings.json');
    const lines = linesOf(result.stdout);
    assert.equal(result.code, 1, outputOf(result));
    assert.ok(
      lines.includes(
        `${settingsPath} is not a JSON object. Fix it or move it away, then run setup again.`,
      ),
      outputOf(result),
    );
    assert.equal(countOf(lines, STOP_LINE), 1, outputOf(result));
    assert.deepEqual(await treeOf(box.projects), before);
  });

  test('a CLAUDE.md that is not UTF-8 stops setup and writes nothing', async () => {
    const box = await sandboxOf();
    await writeIn(box.projects, 'CLAUDE.md', Buffer.from('# Mine\n', 'utf16le'));
    const before = await treeOf(box.projects);
    const result = await runSetupOf(['--projects', box.projects, ...YES_ARGS], box);
    const claudeMd = pathOf(box.projects, 'CLAUDE.md');
    const lines = linesOf(result.stdout);
    assert.equal(result.code, 1, outputOf(result));
    assert.ok(
      lines.includes(`${claudeMd} is not UTF-8 text. Save it as UTF-8, then run setup again.`),
      outputOf(result),
    );
    assert.equal(countOf(lines, STOP_LINE), 1, outputOf(result));
    assert.deepEqual(await treeOf(box.projects), before);
  });

  test('a missing plugin stops setup and writes nothing', async () => {
    const box = await sandboxOf({ vars: { FAKE_PLUGINS: 'superpowers' } });
    const result = await runSetupOf(['--projects', box.projects, ...YES_ARGS], box);
    const lines = linesOf(result.stdout);
    assert.equal(result.code, 1, outputOf(result));
    assert.equal(countOf(lines, MISSING_PLUGIN_LINE), 1, outputOf(result));
    assert.equal(countOf(lines, STOP_LINE), 1, outputOf(result));
    assert.deepEqual(await readdir(box.projects), [], outputOf(result));
  });

  test('the home folder as projects folder is refused', async () => {
    const box = await sandboxOf();
    const result = await runSetupOf(['--projects', box.home, ...YES_ARGS], box);
    const lines = linesOf(result.stdout);
    assert.equal(result.code, 1, outputOf(result));
    assert.ok(lines.includes('Pick a projects folder, not your home folder.'), outputOf(result));
    assert.equal(countOf(lines, STOP_LINE), 1, outputOf(result));
    assert.deepEqual(await readdir(box.home), [], outputOf(result));
  });

  test('a trailing separator and a relative path are resolved before they are saved', async () => {
    const box = await sandboxOf();
    const first = path.join(box.root, 'First Folder');
    const second = path.join(box.root, 'Second Folder');
    await mkdir(first);
    await mkdir(second);
    const withSeparator = await runSetupOf(
      ['--projects', `${first}${path.sep}`, ...YES_ARGS],
      { env: box.env, cwd: box.root },
    );
    assert.equal(withSeparator.code, 0, outputOf(withSeparator));
    const relative = await runSetupOf(['--projects', 'Second Folder', ...YES_ARGS], {
      env: box.env,
      cwd: box.root,
    });
    assert.equal(relative.code, 0, outputOf(relative));
    for (const folder of [first, second]) {
      const saved = JSON.parse(await readFile(pathOf(folder, '.factory/config.json'), 'utf8'));
      assert.equal(path.isAbsolute(saved.projectsFolder), true, saved.projectsFolder);
      assert.equal(saved.projectsFolder.endsWith(path.sep), false, saved.projectsFolder);
      assert.equal(sameFolder(saved.projectsFolder, folder), true, saved.projectsFolder);
    }
  });

  test('a folder inside CLAUDE_CONFIG_DIR is refused', async () => {
    const box = await sandboxOf();
    const configDir = path.join(box.root, 'Claude Config');
    const projects = path.join(configDir, 'Projects');
    await mkdir(projects, { recursive: true });
    box.env.CLAUDE_CONFIG_DIR = configDir;
    const result = await runSetupOf(['--projects', projects, ...YES_ARGS], box);
    const lines = linesOf(result.stdout);
    assert.equal(result.code, 1, outputOf(result));
    assert.ok(
      lines.includes(
        `${projects} is Claude Code's own config folder or inside it. Pick another projects folder.`,
      ),
      outputOf(result),
    );
    assert.equal(countOf(lines, STOP_LINE), 1, outputOf(result));
    assert.deepEqual(await readdir(projects), [], outputOf(result));
  });

  test('a projects folder that holds the Claude config folder is refused', async () => {
    const box = await sandboxOf();
    const claudeFolder = path.join(box.projects, '.claude');
    box.env.CLAUDE_CONFIG_DIR = claudeFolder;
    await writeIn(box.projects, '.claude/settings.json', '{"env": {}}\n');
    const before = await treeOf(box.projects);
    const result = await runSetupOf(['--projects', box.projects, ...YES_ARGS], box);
    const lines = linesOf(result.stdout);
    assert.equal(result.code, 1, outputOf(result));
    assert.ok(
      lines.includes(
        `${claudeFolder} is Claude Code's own config folder. Pick another projects folder.`,
      ),
      outputOf(result),
    );
    assert.equal(countOf(lines, STOP_LINE), 1, outputOf(result));
    assert.deepEqual(await treeOf(box.projects), before, outputOf(result));
  });

  test('a git identity of the projects folder counts', async () => {
    const box = await sandboxOf({ gitIdentity: false });
    const git = createProcesses({ env: box.env, platform: process.platform });
    const commands = [['init'], ['config', 'user.name', 'Ana'], ['config', 'user.email', 'ana@example.com']];
    for (const args of commands) {
      const { code } = await git.run('git', args, { cwd: box.projects });
      assert.equal(code, 0, `git ${args.join(' ')} exited ${code}`);
    }
    const result = await runSetupOf(['--projects', box.projects, ...YES_ARGS], box);
    assert.equal(result.code, 0, outputOf(result));
    assert.equal(await readFile(box.gitConfig, 'utf8'), '');
  });

  test(
    '--dry-run writes nothing and prints the launch commands',
    { skip: !IS_WINDOWS && !IS_MAC },
    async () => {
      const box = await sandboxOf();
      const args = ['--projects', box.projects, '--yes', '--user-name', 'Ana', '--launch', 'terminal', '--dry-run'];
      const result = await runSetupOf(args, box);
      assert.equal(result.code, 0, outputOf(result));
      assert.ok(result.stdout.includes(IS_WINDOWS ? 'wt.exe -w new' : 'osascript -e'), outputOf(result));
      assert.ok(result.stdout.includes('Would write '), outputOf(result));
      assert.deepEqual(await readdir(box.projects), [], outputOf(result));
    },
  );

  test('a dry run over an edited file names its backup and leaves it alone', async () => {
    const box = await sandboxOf();
    const args = ['--projects', box.projects, ...YES_ARGS];
    assert.equal((await runSetupOf(args, box)).code, 0);
    const agent = pathOf(box.projects, '.claude/agents/builder.md');
    await writeFile(agent, 'My edit\n');
    const staleRelative = '.claude/skills/software-factory-board/hooks/stale.ts';
    await writeIn(box.projects, staleRelative, 'stale\n');
    const stale = pathOf(box.projects, staleRelative);
    const before = await treeOf(box.projects);
    const result = await runSetupOf([...args, '--dry-run'], box);
    assert.equal(result.code, 0, outputOf(result));
    const lines = linesOf(result.stdout);
    assert.ok(lines.includes(`Would back up ${agent}`), outputOf(result));
    assert.ok(lines.includes(`Would write ${agent}`), outputOf(result));
    assert.ok(lines.includes(`Would back up ${stale}`), outputOf(result));
    assert.deepEqual(await treeOf(box.projects), before);
  });

  test(
    '--launch desktop runs claude --desktop and prints the steps',
    { skip: !IS_WINDOWS && !IS_MAC },
    async () => {
      const box = await sandboxOf();
      box.env.FAKE_RECORD = path.join(box.root, 'record.txt');
      const args = ['--projects', box.projects, '--yes', '--user-name', 'Ana', '--launch', 'desktop'];
      const result = await runSetupOf(args, box);
      assert.equal(result.code, 0, outputOf(result));
      const recorded = await readFile(box.env.FAKE_RECORD, 'utf8');
      assert.equal(sameFolder(recorded.trim(), box.projects), true, recorded);
      for (const name of ['Worker-1', 'Worker-2', 'Worker-3']) {
        assert.ok(result.stdout.includes(name), outputOf(result));
      }
    },
  );

  test(
    'a launch target this system does not have stops setup before any write',
    { skip: IS_MAC },
    async () => {
      const box = await sandboxOf();
      const choices = [...targetsOf(process.platform), 'none'].join(', ');
      const args = ['--projects', box.projects, '--yes', '--user-name', 'Ana', '--launch', 'tmux'];
      const result = await runSetupOf(args, box);
      const lines = linesOf(result.stdout);
      assert.equal(result.code, 1, outputOf(result));
      assert.ok(lines.includes(`tmux is not available on this system. Pick one of: ${choices}.`), outputOf(result));
      assert.equal(countOf(lines, STOP_LINE), 1, outputOf(result));
      assert.deepEqual(await readdir(box.projects), [], outputOf(result));
    },
  );

  test('an unexpected error before the writes ends with the stop line', async () => {
    const box = await sandboxOf();
    await mkdir(path.join(box.projects, 'CLAUDE.md'));
    const before = await treeOf(box.projects);
    const result = await runSetupOf(['--projects', box.projects, ...YES_ARGS], box);
    assert.equal(result.code, 1, outputOf(result));
    assert.equal(countOf(linesOf(result.stdout), STOP_LINE), 1, outputOf(result));
    assert.ok(result.stdout.includes('EISDIR'), outputOf(result));
    assert.equal(`${result.stdout}${result.stderr}`.includes('    at '), false, outputOf(result));
    assert.deepEqual(await treeOf(box.projects), before);
  });

  test('a failure while writing says to run setup again', async () => {
    const box = await sandboxOf();
    await writeFile(path.join(box.projects, 'plans'), 'not a folder\n');
    const result = await runSetupOf(['--projects', box.projects, ...YES_ARGS], box);
    const lines = linesOf(result.stdout);
    assert.equal(result.code, 1, outputOf(result));
    assert.equal(countOf(lines, WRITING_STOP_LINE), 1, outputOf(result));
    assert.equal(countOf(lines, STOP_LINE), 0, outputOf(result));
  });

  test('main.js imports nothing but the Node check before it has passed', async () => {
    const text = await readFile(MAIN_PATH, 'utf8');
    const imports = linesOf(text).filter((line) => /^import\s/.test(line));
    assert.deepEqual(imports, ["import { nodeProblemOf } from './node-gate.js';"]);
  });
});
