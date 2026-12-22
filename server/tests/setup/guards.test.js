import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { configDirOf, projectsFolderProblemOf } from '../../src/setup/guards.js';

let root;
let home;
let claudeConfig;
let projects;
let clone;

before(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'factory-guards-'));
  home = path.join(root, 'home');
  claudeConfig = path.join(home, '.claude');
  projects = path.join(root, 'projects');
  clone = path.join(projects, 'repo');
  await mkdir(claudeConfig, { recursive: true });
  await mkdir(clone, { recursive: true });
});

after(async () => {
  await rm(root, { recursive: true, force: true });
});

function problemOf(folder, overrides = {}) {
  return projectsFolderProblemOf(folder, {
    home,
    configDir: claudeConfig,
    cloneDir: clone,
    platform: process.platform,
    exists: existsSync,
    ...overrides,
  });
}

function configProblemOf(folder) {
  return `${folder} is Claude Code's own config folder or inside it. Pick another projects folder.`;
}

function ownClaudeProblemOf(ownClaude) {
  return `${ownClaude} is Claude Code's own config folder. Pick another projects folder.`;
}

function cloneProblemOf(folder) {
  return `${folder} is this repository or inside it. Pick another projects folder.`;
}

test('a fresh temp folder passes', async () => {
  const fresh = path.join(root, 'fresh');
  await mkdir(fresh);
  assert.equal(problemOf(fresh), null);
});

test('a folder that does not exist is refused', () => {
  const missing = path.join(root, 'missing');
  assert.equal(
    problemOf(missing),
    `The projects folder ${missing} does not exist. Create it or pick another, then run setup again.`,
  );
});

test('the home folder is refused', () => {
  assert.equal(problemOf(home), 'Pick a projects folder, not your home folder.');
});

test('a drive or filesystem root is refused', () => {
  const exists = () => true;
  assert.equal(
    projectsFolderProblemOf('C:\\', {
      home,
      configDir: claudeConfig,
      cloneDir: clone,
      platform: 'win32',
      exists,
    }),
    'Pick a projects folder, not the root of a drive.',
  );
  assert.equal(
    projectsFolderProblemOf('/', {
      home,
      configDir: claudeConfig,
      cloneDir: clone,
      platform: 'darwin',
      exists,
    }),
    'Pick a projects folder, not the root of a drive.',
  );
});

test('the Claude config folder and a folder inside it are refused', async () => {
  const insideConfig = path.join(claudeConfig, 'x');
  await mkdir(insideConfig);
  assert.equal(configDirOf({}, home), path.join(home, '.claude'));
  assert.equal(problemOf(claudeConfig), configProblemOf(claudeConfig));
  assert.equal(problemOf(insideConfig), configProblemOf(insideConfig));

  const elsewhere = path.join(root, 'elsewhere');
  const insideElsewhere = path.join(elsewhere, 'x');
  await mkdir(insideElsewhere, { recursive: true });
  const configDir = configDirOf({ CLAUDE_CONFIG_DIR: elsewhere }, home);
  assert.equal(problemOf(insideElsewhere, { configDir }), configProblemOf(insideElsewhere));
});

test('a folder whose own .claude is the Claude config folder is refused', async () => {
  const own = path.join(root, 'own');
  const ownClaude = path.join(own, '.claude');
  await mkdir(ownClaude, { recursive: true });
  assert.equal(problemOf(own, { configDir: ownClaude }), ownClaudeProblemOf(ownClaude));

  const linked = path.join(root, 'linked');
  const linkedClaude = path.join(linked, '.claude');
  const configApart = path.join(root, 'config-apart');
  await mkdir(linked);
  await mkdir(configApart);
  await symlink(configApart, linkedClaude, 'junction');
  assert.equal(problemOf(linked, { configDir: configApart }), ownClaudeProblemOf(linkedClaude));
  assert.equal(problemOf(linked, { configDir: linkedClaude }), ownClaudeProblemOf(linkedClaude));

  assert.equal(
    projectsFolderProblemOf('C:\\WORK\\X', {
      home: 'C:\\work\\home',
      configDir: 'c:\\work\\x\\.claude',
      cloneDir: 'C:\\work\\repo',
      platform: 'win32',
      exists: () => true,
    }),
    ownClaudeProblemOf('C:\\WORK\\X\\.claude'),
  );
});

test('a folder with an ordinary .claude of its own passes', async () => {
  const ordinary = path.join(root, 'ordinary');
  const configBeside = path.join(root, 'config-beside');
  await mkdir(path.join(ordinary, '.claude'), { recursive: true });
  await mkdir(configBeside);
  assert.equal(problemOf(ordinary, { configDir: configBeside }), null);
});

test('the clone and a folder inside it are refused', async () => {
  const insideClone = path.join(clone, 'sub');
  await mkdir(insideClone);
  assert.equal(problemOf(clone), cloneProblemOf(clone));
  assert.equal(problemOf(insideClone), cloneProblemOf(insideClone));
});

test('a link to a refused folder is refused', async () => {
  const links = path.join(root, 'links');
  const toHome = path.join(links, 'to-home');
  const toConfig = path.join(links, 'to-config');
  const toClone = path.join(links, 'to-clone');
  await mkdir(links);
  await symlink(home, toHome, 'junction');
  await symlink(claudeConfig, toConfig, 'junction');
  await symlink(clone, toClone, 'junction');
  assert.equal(problemOf(toHome), 'Pick a projects folder, not your home folder.');
  assert.equal(problemOf(toConfig), configProblemOf(toConfig));
  assert.equal(problemOf(toClone), cloneProblemOf(toClone));
});

test('a folder next to the clone or the config folder passes', async () => {
  const nextToClone = `${clone}-other`;
  const nextToConfig = `${claudeConfig}-other`;
  await mkdir(nextToClone);
  await mkdir(nextToConfig);
  assert.equal(problemOf(nextToClone), null);
  assert.equal(problemOf(nextToConfig), null);
});

test('a projects folder that holds the clone passes', () => {
  assert.equal(problemOf(projects), null);
});

test('case differences do not slip past on win32', () => {
  const options = {
    home: 'C:\\work\\home',
    configDir: 'C:\\work\\home\\.claude',
    cloneDir: 'C:\\work\\repo',
    platform: 'win32',
    exists: () => true,
  };
  assert.equal(
    projectsFolderProblemOf('C:\\WORK\\HOME', options),
    'Pick a projects folder, not your home folder.',
  );
  assert.equal(
    projectsFolderProblemOf('c:\\work\\REPO', options),
    'c:\\work\\REPO is this repository or inside it. Pick another projects folder.',
  );
});

test('case differences are not ignored on linux', () => {
  const options = {
    home: '/work/ana',
    configDir: '/work/ana/.claude',
    cloneDir: '/work/repo',
    platform: 'linux',
    exists: () => true,
  };
  assert.equal(projectsFolderProblemOf('/work/REPO', options), null);
});

test('a Windows projects folder with a semicolon is refused', () => {
  const options = {
    home: 'C:\\work\\home',
    configDir: 'C:\\work\\home\\.claude',
    cloneDir: 'C:\\work\\repo',
    platform: 'win32',
    exists: () => true,
  };
  assert.equal(
    projectsFolderProblemOf('C:\\work\\my;projects', options),
    'On Windows the projects folder path cannot contain " or ;.',
  );
});
