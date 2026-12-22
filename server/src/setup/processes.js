import { spawn as spawnChild } from 'node:child_process';
import { createInterface } from 'node:readline';

const SHELL_PROGRAMS = new Set(['claude', 'gh', 'where']);
const PLAIN_WORD = /^[A-Za-z0-9._/-]+$/;
const CAPTURED_STDIO = ['ignore', 'pipe', 'ignore'];
const FAILED = -1;
const REFUSED_WORD_MESSAGE =
  'A command through the shell has a word that is not plain, so nothing was started.';

export function createProcesses({ env, platform, spawn = spawnChild }) {
  const start = ({ file, args, cwd, verbatim, stdio }) => {
    const options = { cwd, env, stdio, ...verbatimOf(verbatim) };
    if (platform === 'win32' && SHELL_PROGRAMS.has(file)) {
      return spawn(shellLineOf([file, ...args]), { ...options, shell: true });
    }
    return spawn(file, args, options);
  };

  return {
    async run(file, args = [], { cwd, verbatim = false } = {}) {
      const child = start({ file, args, cwd, verbatim, stdio: CAPTURED_STDIO });
      const chunks = [];
      child.stdout.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      const code = await endOf(child);
      return { code, stdout: Buffer.concat(chunks).toString('utf8') };
    },
    async runInTerminal(file, args = [], { cwd } = {}) {
      return endOf(start({ file, args, cwd, stdio: 'inherit' }));
    },
  };
}

export function createAsk({ input, output }) {
  return (question) => {
    if (hasEnded(input)) {
      return Promise.resolve(null);
    }
    return askOnce({ input, output, question });
  };
}

function askOnce({ input, output, question }) {
  return new Promise((resolve) => {
    let answer = null;
    const rl = createInterface({ input, output });
    rl.once('close', () => resolve(answer));
    rl.question(question, (text) => {
      answer = text;
      rl.close();
    });
  });
}

function hasEnded(input) {
  return input.readableEnded || input.destroyed;
}

function shellLineOf(words) {
  if (!words.every((word) => PLAIN_WORD.test(word))) {
    throw new Error(REFUSED_WORD_MESSAGE);
  }
  return words.join(' ');
}

function verbatimOf(verbatim) {
  return verbatim === true ? { windowsVerbatimArguments: true } : {};
}

function endOf(child) {
  return new Promise((resolve) => {
    let ended = false;
    const end = (code) => {
      if (!ended) {
        ended = true;
        resolve(codeOf(code));
      }
    };
    child.on('error', () => end(FAILED));
    child.on('close', end);
  });
}

function codeOf(code) {
  return typeof code === 'number' ? code : FAILED;
}
