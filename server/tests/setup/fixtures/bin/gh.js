import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const PROGRAM = 'gh';
const FAKE_MARK = '(fake toolchain)';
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
  return undefined;
}

function isWords(argv, expected) {
  return argv.length === expected.length && expected.every((word, index) => argv[index] === word);
}

function printVersion() {
  process.stdout.write(`gh version 2.0.0 ${FAKE_MARK}\n`);
  return 0;
}

function authStatus() {
  return isSignedIn() ? 0 : FAILED_EXIT;
}

function isSignedIn() {
  return (process.env.FAKE_GH_SIGNED_IN ?? '1') === '1' || existsSync(stateFile('gh-signed-in'));
}

function authLogin() {
  writeFileSync(stateFile('gh-signed-in'), '');
  return 0;
}

function stateFile(name) {
  return path.join(state, name);
}
