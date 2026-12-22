import { execFile } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createProcesses } from '../../../src/setup/processes.js';

const IS_WINDOWS = process.platform === 'win32';
const BIN_FOLDER = path.join(import.meta.dirname, 'bin');
const FAKE_PROGRAMS = ['claude', 'gh'];
const FAKE_MARK = '(fake toolchain)';
const GIT_IDENTITY_TEXT = '[user]\n  name = Ana\n  email = ana@example.com\n';
const WINDOWS_VARS = ['SystemRoot', 'ComSpec', 'PATHEXT'];

export async function testEnvOf({ root, gitIdentity = true, vars = {}, programs = [] }) {
  checkFakeWrappersAreExecutable();
  const home = path.join(root, 'home');
  const state = path.join(root, 'state');
  const temp = path.join(root, 'tmp');
  const gitConfig = path.join(root, 'gitconfig');
  await Promise.all([root, home, state, temp].map((folder) => mkdir(folder, { recursive: true })));
  await writeFile(gitConfig, gitIdentity ? GIT_IDENTITY_TEXT : '');
  const env = {
    PATH: await pathValueOf(programs),
    HOME: home,
    USERPROFILE: home,
    GIT_CONFIG_GLOBAL: gitConfig,
    GIT_CONFIG_NOSYSTEM: '1',
    FAKE_STATE: state,
    ...windowsVarsOf(temp),
    ...vars,
  };
  return { env, home, state, gitConfig };
}

export async function assertFakeToolchain(env) {
  const processes = createProcesses({ env, platform: process.platform });
  for (const program of FAKE_PROGRAMS) {
    const { code, stdout } = await processes.run(program, ['--version'], { cwd: env.FAKE_STATE });
    if (code !== 0 || !stdout.trim().endsWith(FAKE_MARK)) {
      throw new Error(`${program} --version is not the fake toolchain: exit ${code}, output ${JSON.stringify(stdout)}`);
    }
  }
  for (const name of ['HOME', 'USERPROFILE', 'GIT_CONFIG_GLOBAL']) {
    if (!isBelowTempFolder(env[name])) {
      throw new Error(`${name} is not below the temp folder: ${env[name]}`);
    }
  }
}

function checkFakeWrappersAreExecutable() {
  for (const program of FAKE_PROGRAMS) {
    if (IS_WINDOWS) {
      accessSync(path.join(BIN_FOLDER, `${program}.cmd`), constants.F_OK);
    } else {
      accessSync(path.join(BIN_FOLDER, program), constants.X_OK);
    }
  }
}

function windowsVarsOf(temp) {
  if (!IS_WINDOWS) {
    return {};
  }
  const vars = Object.fromEntries(WINDOWS_VARS.map((name) => [name, process.env[name]]));
  return { ...vars, TEMP: temp, TMP: temp };
}

async function pathValueOf(programs) {
  const gitFolder = path.dirname(await locateOf('git'));
  const programFolders = await Promise.all(
    programs.map(async (name) => path.dirname(await locateOf(name))),
  );
  return [BIN_FOLDER, path.dirname(process.execPath), gitFolder, ...programFolders, ...systemFoldersOf()].join(
    path.delimiter,
  );
}

function systemFoldersOf() {
  if (IS_WINDOWS) {
    const systemRoot = process.env.SystemRoot;
    return [path.join(systemRoot, 'System32'), systemRoot];
  }
  return ['/usr/bin', '/bin'];
}

function locateOf(name) {
  const finder = IS_WINDOWS ? 'where' : 'which';
  return new Promise((resolve, reject) => {
    execFile(finder, [name], { env: process.env, windowsHide: true }, (error, stdout) => {
      const [first] = stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
      if (error || first === undefined) {
        reject(new Error(`${name} was not found on this system; the setup tests need it.`));
        return;
      }
      resolve(first);
    });
  });
}

function isBelowTempFolder(value) {
  if (!value) {
    return false;
  }
  const temp = path.resolve(os.tmpdir());
  const target = path.resolve(value);
  const [tempFolder, folder] = IS_WINDOWS ? [temp.toLowerCase(), target.toLowerCase()] : [temp, target];
  return folder.startsWith(`${tempFolder}${path.sep}`);
}
