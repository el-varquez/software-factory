import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { desktopStepsOf } from '../../src/launch/desktop.js';
import { appleScriptLinesOf } from '../../src/launch/mac-terminal.js';
import { launch } from '../../src/launch/run.js';
import { boardCommandOf, sessionsOf } from '../../src/launch/sessions.js';
import { tmuxCommandsOf } from '../../src/launch/tmux.js';
import { windowsTerminalLineOf } from '../../src/launch/windows-terminal.js';

const projectsFolder = path.join(os.tmpdir(), 'My Projects');
const cloneDir = path.join(os.tmpdir(), 'My Clone');
const OK = Object.freeze({ code: 0, stdout: '' });
const FAILED = Object.freeze({ code: 1, stdout: '' });
const BARE_WORD = /^[A-Za-z0-9._-]+$/;
const TMUX_FREE = Object.freeze({
  'tmux -V': { code: 0, stdout: 'tmux 3.4\n' },
  'tmux has-session -t software-factory': { code: 1, stdout: '' },
});

function defaultConfig(folder = projectsFolder) {
  return defaultConfigOf({ projectsFolder: folder, userName: 'Ana' });
}

function layoutOf(config) {
  return {
    sessions: sessionsOf(config),
    projectsFolder: config.projectsFolder,
    board: boardCommandOf(config, cloneDir),
  };
}

function alwaysOk() {
  return OK;
}

function answersOf(table) {
  return (file, args) => table[[file, ...args].join(' ')] ?? OK;
}

function tmuxAnswerWith(versionText) {
  return answersOf({ ...TMUX_FREE, 'tmux -V': { code: 0, stdout: versionText } });
}

function failingOn(file, args, otherwise) {
  return (calledFile, calledArgs) =>
    calledFile === file && JSON.stringify(calledArgs) === JSON.stringify(args)
      ? FAILED
      : otherwise(calledFile, calledArgs);
}

function recordingExec(answer) {
  const calls = [];
  const exec = async (file, args, options) => {
    calls.push({ file, args, options });
    return answer(file, args);
  };
  return { exec, calls };
}

async function launchWith(
  target,
  { platform, dryRun = false, config = defaultConfig(), answer = alwaysOk },
) {
  const { exec, calls } = recordingExec(answer);
  const lines = [];
  const code = await launch(target, config, {
    cloneDir,
    platform,
    dryRun,
    exec,
    print: (line) => lines.push(line),
  });
  return { code, calls, lines };
}

function argsOf(calls) {
  return calls.map((call) => call.args);
}

function singleQuoted(text) {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

function quotedWord(word) {
  return BARE_WORD.test(word) ? word : singleQuoted(word);
}

test('dry run prints and runs nothing', async () => {
  const cases = [
    ['terminal', 'win32', 'wt.exe'],
    ['desktop', 'win32', 'claude'],
    ['terminal', 'darwin', 'osascript'],
    ['tmux', 'darwin', 'tmux'],
    ['desktop', 'darwin', 'claude'],
  ];
  for (const [target, platform, firstWord] of cases) {
    const { code, calls, lines } = await launchWith(target, { platform, dryRun: true });
    assert.equal(code, 0, `${target} on ${platform}`);
    assert.deepEqual(calls, []);
    assert.equal(lines[0].split(' ')[0], firstWord);
  }
});

test('a tmux dry run prints every command as it would run', async () => {
  const config = defaultConfig();
  const layout = layoutOf(config);
  const expected = tmuxCommandsOf(layout.sessions, layout).map(
    (argv) => `tmux ${argv.map(quotedWord).join(' ')}`,
  );
  const { code, calls, lines } = await launchWith('tmux', {
    platform: 'darwin',
    dryRun: true,
    config,
  });
  assert.equal(code, 0);
  assert.deepEqual(calls, []);
  assert.deepEqual(lines, expected);
  assert.equal(
    lines[0],
    `tmux new-session -d -s software-factory -n sessions -x 200 -y 60 -c '${projectsFolder}' -e 'FACTORY_LANE=Orchestrator' 'claude --name Orchestrator --model sonnet --effort medium'`,
  );
});

test('a Terminal dry run prints every osascript line quoted for the shell', async () => {
  const config = defaultConfig();
  const layout = layoutOf(config);
  const expected = appleScriptLinesOf(layout.sessions, layout).map(
    (script) => `osascript -e ${singleQuoted(script)}`,
  );
  const { code, calls, lines } = await launchWith('terminal', {
    platform: 'darwin',
    dryRun: true,
    config,
  });
  assert.equal(code, 0);
  assert.deepEqual(calls, []);
  assert.deepEqual(lines, expected);
});

test('windows terminal runs wt.exe with the verbatim line', async () => {
  const config = defaultConfig();
  const line = windowsTerminalLineOf(sessionsOf(config), layoutOf(config));
  const { code, calls } = await launchWith('terminal', { platform: 'win32', config });
  assert.equal(code, 0);
  assert.deepEqual(calls, [
    { file: 'where', args: ['wt.exe'], options: { cwd: projectsFolder } },
    { file: 'wt.exe', args: [line], options: { cwd: projectsFolder, verbatim: true } },
  ]);
});

test('a missing wt.exe gives its message', async () => {
  const { code, calls, lines } = await launchWith('terminal', {
    platform: 'win32',
    answer: answersOf({ 'where wt.exe': FAILED }),
  });
  assert.equal(code, 1);
  assert.deepEqual(argsOf(calls), [['wt.exe']]);
  assert.deepEqual(lines, [
    'Windows Terminal (wt.exe) was not found. Install it with winget install Microsoft.WindowsTerminal, or pick Claude Code Desktop.',
  ]);
});

test('a projects folder Windows Terminal cannot take is refused before anything runs', async () => {
  const config = defaultConfig(path.join(os.tmpdir(), 'Ana;Projects'));
  for (const dryRun of [false, true]) {
    const { code, calls, lines } = await launchWith('terminal', { platform: 'win32', dryRun, config });
    assert.equal(code, 1);
    assert.deepEqual(calls, []);
    assert.deepEqual(lines, ['On Windows the projects folder path cannot contain " or ;.']);
  }
});

test('terminal on darwin runs one osascript per session and one for the board', async () => {
  const config = defaultConfig();
  const scripts = appleScriptLinesOf(sessionsOf(config), layoutOf(config));
  const { code, calls } = await launchWith('terminal', { platform: 'darwin', config });
  assert.equal(code, 0);
  assert.equal(scripts.length, 7);
  assert.deepEqual(
    calls,
    scripts.map((line) => ({ file: 'osascript', args: ['-e', line], options: { cwd: projectsFolder } })),
  );
});

test('tmux older than 3.2 is refused', async () => {
  const old = await launchWith('tmux', {
    platform: 'darwin',
    answer: tmuxAnswerWith('tmux 3.1c\n'),
  });
  assert.equal(old.code, 1);
  assert.deepEqual(old.lines, ['tmux 3.1c is older than 3.2. Run brew upgrade tmux.']);
  assert.deepEqual(argsOf(old.calls), [['-V']]);

  for (const versionText of ['tmux 3.2a\n', 'tmux 3.10\n', 'tmux master\n']) {
    const accepted = await launchWith('tmux', {
      platform: 'darwin',
      answer: tmuxAnswerWith(versionText),
    });
    assert.equal(accepted.code, 0, versionText);
    assert.deepEqual(accepted.lines, ['Attach with: tmux attach -t software-factory']);
  }
});

test('a missing tmux gives its message', async () => {
  const { code, calls, lines } = await launchWith('tmux', {
    platform: 'darwin',
    answer: answersOf({ 'tmux -V': { code: -1, stdout: '' } }),
  });
  assert.equal(code, 1);
  assert.deepEqual(argsOf(calls), [['-V']]);
  assert.deepEqual(lines, ['tmux was not found. Install it with brew install tmux.']);
});

test('an existing tmux session is refused with the message', async () => {
  const { code, calls, lines } = await launchWith('tmux', {
    platform: 'darwin',
    answer: answersOf({
      ...TMUX_FREE,
      'tmux has-session -t software-factory': { code: 0, stdout: '' },
    }),
  });
  assert.equal(code, 1);
  assert.deepEqual(argsOf(calls), [['-V'], ['has-session', '-t', 'software-factory']]);
  assert.deepEqual(lines, [
    'A tmux session named software-factory is already running. Attach with tmux attach -t software-factory, or end it with tmux kill-session -t software-factory.',
  ]);
});

test('tmux runs every command then prints the attach line', async () => {
  const config = defaultConfig();
  const layout = layoutOf(config);
  const commands = tmuxCommandsOf(layout.sessions, layout);
  const { code, calls, lines } = await launchWith('tmux', {
    platform: 'darwin',
    config,
    answer: tmuxAnswerWith('tmux 3.4\n'),
  });
  assert.equal(code, 0);
  assert.deepEqual(calls, [
    { file: 'tmux', args: ['-V'], options: { cwd: projectsFolder } },
    { file: 'tmux', args: ['has-session', '-t', 'software-factory'], options: { cwd: projectsFolder } },
    ...commands.map((argv) => ({ file: 'tmux', args: argv, options: { cwd: projectsFolder } })),
  ]);
  assert.deepEqual(lines, ['Attach with: tmux attach -t software-factory']);
});

test('a launch command that fails stops the launch', async () => {
  const config = defaultConfig();
  const layout = layoutOf(config);
  const tmuxCommands = tmuxCommandsOf(layout.sessions, layout);

  const tmux = await launchWith('tmux', {
    platform: 'darwin',
    config,
    answer: failingOn('tmux', tmuxCommands[1], tmuxAnswerWith('tmux 3.4\n')),
  });
  assert.equal(tmux.code, 1);
  assert.deepEqual(argsOf(tmux.calls), [
    ['-V'],
    ['has-session', '-t', 'software-factory'],
    tmuxCommands[0],
    tmuxCommands[1],
  ]);
  assert.deepEqual(tmux.lines, ['Could not run tmux (exit code 1).']);

  const windowsLine = windowsTerminalLineOf(layout.sessions, layout);
  const windows = await launchWith('terminal', {
    platform: 'win32',
    config,
    answer: failingOn('wt.exe', [windowsLine], alwaysOk),
  });
  assert.equal(windows.code, 1);
  assert.deepEqual(windows.calls.map((call) => call.file), ['where', 'wt.exe']);
  assert.deepEqual(windows.lines, ['Could not run wt.exe (exit code 1).']);

  const scripts = appleScriptLinesOf(layout.sessions, layout);
  const mac = await launchWith('terminal', {
    platform: 'darwin',
    config,
    answer: failingOn('osascript', ['-e', scripts[1]], alwaysOk),
  });
  assert.equal(mac.code, 1);
  assert.equal(mac.calls.length, 2);
  assert.deepEqual(mac.lines, ['Could not run osascript (exit code 1).']);
});

test('desktop runs claude --desktop once in the projects folder and prints the steps', async () => {
  const config = defaultConfig();
  const { code, calls, lines } = await launchWith('desktop', { platform: 'win32', config });
  assert.equal(code, 0);
  assert.deepEqual(calls, [
    { file: 'claude', args: ['--desktop'], options: { cwd: projectsFolder } },
  ]);
  assert.deepEqual(lines, desktopStepsOf(config, 'win32'));
});

test('a failed claude --desktop still prints the steps', async () => {
  const config = defaultConfig();
  const { code, lines } = await launchWith('desktop', {
    platform: 'darwin',
    config,
    answer: answersOf({ 'claude --desktop': FAILED }),
  });
  assert.equal(code, 0);
  assert.deepEqual(lines, [
    'Could not open Claude Code Desktop from here; open it yourself.',
    ...desktopStepsOf(config, 'darwin'),
  ]);
});

test('tmux on win32 is not available', async () => {
  const { code, calls, lines } = await launchWith('tmux', { platform: 'win32' });
  assert.equal(code, 1);
  assert.deepEqual(calls, []);
  assert.deepEqual(lines, ['tmux is not available on this system. Pick one of: terminal, desktop.']);
});
