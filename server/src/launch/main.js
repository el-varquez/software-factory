import { exec, execFile } from 'node:child_process';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { configPathOf, loadConfig } from '../config/load.js';
import { launch } from './run.js';

const USAGE = 'Usage: npm run launch -- --projects <dir> --target <terminal|tmux|desktop> [--dry-run]';
const CLONE_DIR = path.join(import.meta.dirname, '..', '..', '..');
const SHELL_WORDED_PROGRAMS = new Set(['claude', 'where']);
const FLAG_OPTIONS = {
  projects: { type: 'string' },
  target: { type: 'string' },
  'dry-run': { type: 'boolean' },
};

function parseFlagsOf(argv) {
  try {
    return parseArgs({ args: argv, options: FLAG_OPTIONS, strict: true, allowPositionals: false }).values;
  } catch {
    return null;
  }
}

function isCompleteFlags(flags) {
  return Boolean(flags?.projects && flags?.target);
}

function exitCodeOf(error) {
  if (!error) {
    return 0;
  }
  return typeof error.code === 'number' ? error.code : -1;
}

function runProgram(file, args, { cwd, verbatim = false }) {
  return new Promise((resolve) => {
    const onDone = (error, stdout) => resolve({ code: exitCodeOf(error), stdout });
    if (process.platform === 'win32' && SHELL_WORDED_PROGRAMS.has(file)) {
      // Windows starts a .cmd only through a shell; these words are fixed text.
      exec([file, ...args].join(' '), { cwd }, onDone);
    } else {
      execFile(file, args, { cwd, windowsVerbatimArguments: verbatim === true }, onDone);
    }
  });
}

async function main() {
  const flags = parseFlagsOf(process.argv.slice(2));
  if (!isCompleteFlags(flags)) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }
  const projectsFolder = path.resolve(flags.projects);
  const loaded = await loadConfig(projectsFolder);
  if (loaded.kind === 'missing') {
    console.log(`No factory config at ${configPathOf(projectsFolder)}. Run npm run setup first.`);
    process.exitCode = 1;
    return;
  }
  if (loaded.kind === 'invalid') {
    loaded.errors.forEach((error) => console.log(error));
    process.exitCode = 1;
    return;
  }
  process.exitCode = await launch(flags.target, loaded.config, {
    cloneDir: CLONE_DIR,
    platform: process.platform,
    dryRun: flags['dry-run'] === true,
    exec: runProgram,
    print: console.log,
  });
}

await main();
