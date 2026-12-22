import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const PROGRAM = 'claude';
const DEFAULT_VERSION = '2.1.337';
const DEFAULT_PLUGINS = 'superpowers,mattpocock-skills';
const MARKETPLACE_SUFFIX = '@claude-plugins-official';
const FAKE_MARK = '(fake toolchain)';
const SESSION_FLAGS = ['--name', '--model', '--effort'];
const SLEEP_MS = 300000;
const UNKNOWN_COMMAND_EXIT = 2;
const FAILED_EXIT = 1;

const words = process.argv.slice(2);
const state = process.env.FAKE_STATE;

if (!state) {
  process.exitCode = UNKNOWN_COMMAND_EXIT;
} else {
  main();
}

function main() {
  const text = [PROGRAM, ...words].join(' ');
  appendFileSync(path.join(state, 'calls.log'), `${text}\n`);
  if (failingCommandsOf().includes(text)) {
    process.exitCode = FAILED_EXIT;
    return;
  }
  const handler = handlerOf(words);
  process.exitCode = handler === undefined ? UNKNOWN_COMMAND_EXIT : handler();
}

function failingCommandsOf() {
  return (process.env.FAKE_FAIL ?? '').split(',').map((command) => command.trim());
}

function handlerOf(argv) {
  if (isWords(argv, ['--version'])) {
    return printVersion;
  }
  if (isWords(argv, ['auth', 'status'])) {
    return authStatus;
  }
  if (isWords(argv, ['auth', 'login'])) {
    return authLogin;
  }
  if (isWords(argv, ['plugin', 'list', '--json'])) {
    return pluginList;
  }
  if (argv.length === 5 && argv[0] === 'plugin' && argv[1] === 'install' && argv[3] === '--marketplace') {
    return () => installPlugin(argv[2]);
  }
  if (isWords(argv, ['--desktop'])) {
    return recordDesktop;
  }
  if (isSessionArgv(argv)) {
    return keepSessionRunning;
  }
  return undefined;
}

function isWords(argv, expected) {
  return argv.length === expected.length && expected.every((word, index) => argv[index] === word);
}

function isSessionArgv(argv) {
  return (
    argv.length === SESSION_FLAGS.length * 2 &&
    SESSION_FLAGS.every((flag, index) => argv[index * 2] === flag)
  );
}

function printVersion() {
  const version = process.env.FAKE_CLAUDE_VERSION ?? DEFAULT_VERSION;
  process.stdout.write(`${version} (Claude Code) ${FAKE_MARK}\n`);
  return 0;
}

function authStatus() {
  return isSignedIn() ? 0 : FAILED_EXIT;
}

function isSignedIn() {
  return (process.env.FAKE_CLAUDE_SIGNED_IN ?? '1') === '1' || existsSync(stateFile('claude-signed-in'));
}

function authLogin() {
  writeFileSync(stateFile('claude-signed-in'), '');
  return 0;
}

function pluginList() {
  const names = new Set([...configuredPlugins(), ...installedPlugins()]);
  const plugins = [...names].map((name) => ({ id: `${name}${MARKETPLACE_SUFFIX}`, enabled: true }));
  process.stdout.write(JSON.stringify(plugins));
  return 0;
}

function configuredPlugins() {
  return (process.env.FAKE_PLUGINS ?? DEFAULT_PLUGINS)
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
}

function installedPlugins() {
  return ['superpowers', 'mattpocock-skills'].filter((name) => existsSync(stateFile(`plugin-${name}`)));
}

function installPlugin(name) {
  writeFileSync(stateFile(`plugin-${name}`), '');
  return 0;
}

function recordDesktop() {
  if (process.env.FAKE_RECORD) {
    writeFileSync(process.env.FAKE_RECORD, process.cwd());
  }
  return 0;
}

function keepSessionRunning() {
  setTimeout(() => {}, SLEEP_MS);
  return 0;
}

function stateFile(name) {
  return path.join(state, name);
}
