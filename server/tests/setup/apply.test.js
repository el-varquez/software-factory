import assert from 'node:assert/strict';
import * as fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { factoryFilesOf } from '../../src/render/factory-files.js';
import { applyPlan, backupStampOf } from '../../src/setup/apply.js';
import { changesOf, installPlanOf } from '../../src/setup/install-plan.js';

const cloneDir = path.join(import.meta.dirname, '..', '..', '..');
const NOW = new Date('2026-12-22T09:00:00.000Z');
const STAMP = '2026-12-22-090000';
const SKILL_FOLDER = path.join('.claude', 'skills', 'software-factory-board');
const BUILDER = path.join('.claude', 'agents', 'builder.md');
const STALE_HOOK = path.join(SKILL_FOLDER, 'hooks', 'stale.ts');
const folders = [];

after(async () => {
  await Promise.all(folders.map((folder) => fsp.rm(folder, { recursive: true, force: true })));
});

async function projectsFolderOf() {
  const folder = await fsp.mkdtemp(path.join(os.tmpdir(), 'setup apply '));
  folders.push(folder);
  return folder;
}

function configOf(projectsFolder) {
  return defaultConfigOf({ projectsFolder, userName: 'Ana' });
}

async function writeFileIn(folder, relativePath, content) {
  const target = path.join(folder, relativePath);
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.writeFile(target, content);
}

function backupOf(projectsFolder, relativePath, stamp = STAMP) {
  return path.join(projectsFolder, '.factory', 'backups', stamp, relativePath);
}

async function setupRun(config, { stamp = STAMP, fs, lines = [] } = {}) {
  const plan = await installPlanOf({ config, cloneDir, now: NOW });
  assert.ok(!('error' in plan));
  const changes = await changesOf(plan.writes);
  await applyPlan({
    ...plan,
    changes,
    projectsFolder: config.projectsFolder,
    stamp,
    fs,
    print: (line) => lines.push(line),
  });
  return lines;
}

async function setupThenEditBuilder() {
  const projectsFolder = await projectsFolderOf();
  const config = configOf(projectsFolder);
  await setupRun(config);
  await writeFileIn(projectsFolder, BUILDER, 'my own builder rules\n');
  return { projectsFolder, config };
}

test('a changed file is backed up before it is replaced', async () => {
  const { projectsFolder, config } = await setupThenEditBuilder();
  await setupRun(config);
  assert.equal(await fsp.readFile(backupOf(projectsFolder, BUILDER), 'utf8'), 'my own builder rules\n');
  const rendered = (await factoryFilesOf(config)).find((file) => file.path === '.claude/agents/builder.md');
  assert.equal(await fsp.readFile(path.join(projectsFolder, BUILDER), 'utf8'), rendered.text);
});

test('the backup mirrors the relative path', async () => {
  const { projectsFolder, config } = await setupThenEditBuilder();
  const lines = await setupRun(config);
  const backupPath = path.join(projectsFolder, '.factory', 'backups', STAMP, '.claude', 'agents', 'builder.md');
  assert.ok(lines.includes(`Kept your old copy as ${backupPath}`));
  assert.equal(await fsp.readFile(backupPath, 'utf8'), 'my own builder rules\n');
});

test('a new file needs no backup', async () => {
  const projectsFolder = await projectsFolderOf();
  const lines = await setupRun(configOf(projectsFolder));
  await assert.rejects(fsp.stat(path.join(projectsFolder, '.factory', 'backups')), { code: 'ENOENT' });
  assert.ok(lines.includes(`Wrote ${path.join(projectsFolder, BUILDER)}`));
  assert.equal(lines.some((line) => line.startsWith('Kept your old copy')), false);
});

test('a second run in the same second gets stamp-2', async () => {
  const projectsFolder = await projectsFolderOf();
  const config = configOf(projectsFolder);
  await setupRun(config);
  await writeFileIn(projectsFolder, BUILDER, 'first original\n');
  await setupRun(config);
  await writeFileIn(projectsFolder, BUILDER, 'second original\n');
  const lines = await setupRun(config);
  assert.equal(await fsp.readFile(backupOf(projectsFolder, BUILDER), 'utf8'), 'first original\n');
  assert.equal(await fsp.readFile(backupOf(projectsFolder, BUILDER, `${STAMP}-2`), 'utf8'), 'second original\n');
  assert.ok(lines.includes(`Kept your old copy as ${backupOf(projectsFolder, BUILDER, `${STAMP}-2`)}`));
});

test('a stale plugin file is moved into the backup', async () => {
  const projectsFolder = await projectsFolderOf();
  const config = configOf(projectsFolder);
  await setupRun(config);
  await writeFileIn(projectsFolder, STALE_HOOK, 'stale hook\n');
  const lines = await setupRun(config);
  await assert.rejects(fsp.stat(path.join(projectsFolder, STALE_HOOK)), { code: 'ENOENT' });
  assert.equal(await fsp.readFile(backupOf(projectsFolder, STALE_HOOK), 'utf8'), 'stale hook\n');
  assert.ok(lines.includes(`Kept your old copy as ${backupOf(projectsFolder, STALE_HOOK)}`));
});

test('a second run over its own result backs up nothing', async () => {
  const projectsFolder = await projectsFolderOf();
  const config = configOf(projectsFolder);
  await setupRun(config);
  await writeFileIn(projectsFolder, path.join(SKILL_FOLDER, '.claude-plugin', 'types', 'x.d.ts'), 'declare const x: number;\n');
  await writeFileIn(projectsFolder, path.join(SKILL_FOLDER, 'tsconfig.json'), '{}\n');
  const lines = await setupRun(config);
  assert.ok(lines.length > 0);
  assert.ok(lines.every((line) => line.startsWith('Unchanged ')));
  await assert.rejects(fsp.stat(path.join(projectsFolder, '.factory', 'backups')), { code: 'ENOENT' });
  assert.equal(await fsp.readFile(path.join(projectsFolder, SKILL_FOLDER, 'tsconfig.json'), 'utf8'), '{}\n');
});

test('every backup is done before the first write', async () => {
  const { projectsFolder, config } = await setupThenEditBuilder();
  await writeFileIn(projectsFolder, STALE_HOOK, 'stale hook\n');
  const events = [];
  const recordingFs = {
    ...fsp,
    copyFile: (from, to) => {
      events.push('backup');
      return fsp.copyFile(from, to);
    },
    rename: (from, to) => {
      events.push('backup');
      return fsp.rename(from, to);
    },
    writeFile: (file, data) => {
      events.push('write');
      return fsp.writeFile(file, data);
    },
  };
  await setupRun(config, { fs: recordingFs });
  const lastBackup = events.lastIndexOf('backup');
  const firstWrite = events.indexOf('write');
  assert.ok(lastBackup >= 0);
  assert.ok(firstWrite > lastBackup);
});

test('a backup keeps the bytes of a file that is not text', async () => {
  const projectsFolder = await projectsFolderOf();
  const config = configOf(projectsFolder);
  await setupRun(config);
  const original = Buffer.from([0xff, 0xfe, 0x00, 0x80, 0x0d, 0x0a, 0xc3]);
  await writeFileIn(projectsFolder, BUILDER, original);
  await setupRun(config);
  assert.deepEqual(await fsp.readFile(backupOf(projectsFolder, BUILDER)), original);
});

test('backupStampOf writes local time as YYYY-MM-DD-HHmmss', () => {
  assert.equal(backupStampOf(new Date(2026, 11, 22, 9, 5, 7)), '2026-12-22-090507');
});
