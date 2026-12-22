import assert from 'node:assert/strict';
import * as fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { configPathOf, configTextOf, factoryDirOf } from '../../src/config/load.js';
import { factoryFilesOf } from '../../src/render/factory-files.js';
import { applyPlan } from '../../src/setup/apply.js';
import { changesOf, installPlanOf, listFiles, readBytes } from '../../src/setup/install-plan.js';

const cloneDir = path.join(import.meta.dirname, '..', '..', '..');
const pluginSource = path.join(cloneDir, 'server', 'plugin', 'software-factory-board');
const NOW = new Date('2026-12-22T09:00:00.000Z');
const STAMP = '2026-12-22-090000';
const SKILL_FOLDER = path.join('.claude', 'skills', 'software-factory-board');
const SETTINGS = path.join('.claude', 'settings.json');
const UTF8_TEXT_FILES = [
  ['CLAUDE.md', '# Mine\ncaf\u00e9\n'],
  [SETTINGS, '{ "model": "caf\u00e9" }\n'],
];
const UTF16_BOM = Buffer.from([0xff, 0xfe]);
const NOT_UTF8_BYTES_OF = [
  (text) => Buffer.from(text, 'utf16le'),
  (text) => Buffer.concat([UTF16_BOM, Buffer.from(text, 'utf16le')]),
  (text) => Buffer.from(text, 'latin1'),
];
const folders = [];

after(async () => {
  await Promise.all(folders.map((folder) => fsp.rm(folder, { recursive: true, force: true })));
});

async function projectsFolderOf() {
  const folder = await fsp.mkdtemp(path.join(os.tmpdir(), 'setup plan '));
  folders.push(folder);
  return folder;
}

function configOf(projectsFolder) {
  return defaultConfigOf({ projectsFolder, userName: 'Ana' });
}

function planOf(config) {
  return installPlanOf({ config, cloneDir, now: NOW });
}

async function writeFileIn(folder, relativePath, content) {
  const target = path.join(folder, relativePath);
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.writeFile(target, content);
}

function forwardSlashesOf(filePath) {
  return filePath.split(path.sep).join('/');
}

function relativeWritesOf(plan, projectsFolder) {
  return plan.writes.map((write) => forwardSlashesOf(path.relative(projectsFolder, write.path)));
}

function afterOf(plan) {
  return new Map(plan.writes.map((write) => [write.path, write.after]));
}

function copyFolderOf(projectsFolder) {
  return path.join(projectsFolder, SKILL_FOLDER);
}

async function pluginFilesOfClone() {
  const files = await listFiles(pluginSource);
  return files.filter(
    (relativePath) =>
      relativePath === '.claude-plugin/plugin.json' ||
      relativePath.startsWith('hooks/') ||
      relativePath.startsWith('types/'),
  );
}

async function snapshotOf(folder) {
  const files = await listFiles(folder);
  const entries = await Promise.all(
    files.map(async (relativePath) => [
      relativePath,
      (await readBytes(path.join(folder, relativePath))).toString('base64'),
    ]),
  );
  return Object.fromEntries(entries);
}

async function exists(filePath) {
  return fsp.stat(filePath).then(
    () => true,
    () => false,
  );
}

test('the plan holds the config, eight rendered files, CLAUDE.md, settings, status and the plugin copy', async () => {
  const projectsFolder = await projectsFolderOf();
  const config = configOf(projectsFolder);
  const plan = await planOf(config);
  const rendered = await factoryFilesOf(config);
  assert.equal(rendered.length, 8);
  const expected = [
    '.factory/config.json',
    ...rendered.map((file) => file.path),
    'CLAUDE.md',
    '.claude/settings.json',
    '.factory/status.json',
    ...(await pluginFilesOfClone()).map((relativePath) => `${forwardSlashesOf(SKILL_FOLDER)}/${relativePath}`),
  ];
  assert.deepEqual(relativeWritesOf(plan, projectsFolder).sort(), expected.sort());

  const writtenAt = afterOf(plan);
  for (const file of rendered) {
    assert.equal(writtenAt.get(path.join(projectsFolder, file.path)), file.text);
  }
  assert.equal(writtenAt.get(configPathOf(projectsFolder)), configTextOf(config));
  assert.equal(writtenAt.get(path.join(projectsFolder, 'CLAUDE.md')), '@.claude/factory/factory.md\n');
  const settings = JSON.parse(writtenAt.get(path.join(projectsFolder, SETTINGS)));
  assert.equal(settings.env.FACTORY_DIR, forwardSlashesOf(factoryDirOf(projectsFolder)));
  assert.deepEqual(plan.dirs, [path.join(factoryDirOf(projectsFolder), 'lanes'), config.plansFolder]);
  assert.deepEqual(plan.moves, []);
});

test('status.json is planned only when absent', async () => {
  const projectsFolder = await projectsFolderOf();
  const config = configOf(projectsFolder);
  const statusPath = path.join(factoryDirOf(projectsFolder), 'status.json');
  const fresh = await planOf(config);
  const statusWrite = fresh.writes.find((write) => write.path === statusPath);
  assert.equal(
    statusWrite.after,
    `${JSON.stringify({ updatedAt: NOW.toISOString(), slot: null, queue: [], recent: [] }, null, 2)}\n`,
  );

  await writeFileIn(projectsFolder, path.join('.factory', 'status.json'), '{"slot":"kept"}\n');
  const again = await planOf(config);
  assert.equal(again.writes.some((write) => write.path === statusPath), false);
});

test('the plugin copy leaves the tests out', async () => {
  const projectsFolder = await projectsFolderOf();
  const plan = await planOf(configOf(projectsFolder));
  const copied = relativeWritesOf(plan, projectsFolder).filter((relativePath) =>
    relativePath.startsWith(`${forwardSlashesOf(SKILL_FOLDER)}/`),
  );
  assert.equal(copied.length, (await pluginFilesOfClone()).length);
  assert.equal(copied.some((relativePath) => relativePath.includes('/tests/')), false);
});

test('a stale file in the plugin copy is planned as a move', async () => {
  const projectsFolder = await projectsFolderOf();
  const copy = copyFolderOf(projectsFolder);
  await writeFileIn(copy, path.join('hooks', 'stale.ts'), 'old hook\n');
  await writeFileIn(copy, path.join('tests', 'old.test.ts'), 'old test\n');
  const plan = await planOf(configOf(projectsFolder));
  assert.deepEqual(plan.moves, [path.join(copy, 'hooks', 'stale.ts')]);
});

test('an invalid settings.json ends the plan with its error and nothing else', async () => {
  const projectsFolder = await projectsFolderOf();
  await writeFileIn(projectsFolder, SETTINGS, '[]\n');
  const plan = await planOf(configOf(projectsFolder));
  assert.deepEqual(plan, {
    error: `${path.join(projectsFolder, SETTINGS)} is not a JSON object. Fix it or move it away, then run setup again.`,
  });
});

test('a second plan over its own result has no changes', async () => {
  const projectsFolder = await projectsFolderOf();
  const config = configOf(projectsFolder);
  const first = await planOf(config);
  await applyPlan({
    ...first,
    changes: await changesOf(first.writes),
    projectsFolder,
    stamp: STAMP,
    print: () => {},
  });
  const second = await planOf(config);
  assert.deepEqual(await changesOf(second.writes), []);
  assert.deepEqual(second.moves, []);
});

test("Claude Code's own files in the plugin copy stay", async () => {
  const projectsFolder = await projectsFolderOf();
  const copy = copyFolderOf(projectsFolder);
  const ownTypes = path.join(copy, '.claude-plugin', 'types', 'x.d.ts');
  const ownTsconfig = path.join(copy, 'tsconfig.json');
  await writeFileIn(copy, path.join('.claude-plugin', 'types', 'x.d.ts'), 'declare const x: number;\n');
  await writeFileIn(copy, 'tsconfig.json', '{}\n');
  const plan = await planOf(configOf(projectsFolder));
  assert.deepEqual(plan.moves, []);
  const planned = plan.writes.map((write) => write.path);
  assert.equal(planned.includes(ownTypes), false);
  assert.equal(planned.includes(ownTsconfig), false);
});

test('a hand-formatted config.json stays as it is', async () => {
  const projectsFolder = await projectsFolderOf();
  const config = configOf(projectsFolder);
  const handText = `${JSON.stringify(config, null, 4)}\n\n`;
  await writeFileIn(projectsFolder, path.join('.factory', 'config.json'), handText);
  const plan = await planOf(config);
  const configFile = configPathOf(projectsFolder);
  const configWrite = plan.writes.find((write) => write.path === configFile);
  assert.deepEqual(Buffer.from(configWrite.after), Buffer.from(handText));
  const changes = await changesOf(plan.writes);
  assert.equal(changes.some((change) => change.path === configFile), false);
});

test('a CLAUDE.md or settings.json that is not UTF-8 ends the plan', async () => {
  for (const [target, text] of UTF8_TEXT_FILES) {
    for (const bytesOf of NOT_UTF8_BYTES_OF) {
      const projectsFolder = await projectsFolderOf();
      for (const [file, validText] of UTF8_TEXT_FILES) {
        await writeFileIn(projectsFolder, file, validText);
      }
      await writeFileIn(projectsFolder, target, bytesOf(text));
      const plan = await planOf(configOf(projectsFolder));
      assert.deepEqual(plan, {
        error: `${path.join(projectsFolder, target)} is not UTF-8 text. Save it as UTF-8, then run setup again.`,
      });
    }
  }
});

test('planning writes nothing', async () => {
  const projectsFolder = await projectsFolderOf();
  await writeFileIn(projectsFolder, 'CLAUDE.md', '# Mine\n');
  await writeFileIn(projectsFolder, SETTINGS, '{"model":"x"}\n');
  const before = await snapshotOf(projectsFolder);
  await planOf(configOf(projectsFolder));
  assert.deepEqual(await snapshotOf(projectsFolder), before);
  assert.equal(await exists(factoryDirOf(projectsFolder)), false);
});

test('readBytes and listFiles handle a missing file or folder, and list every file at any depth', async () => {
  const projectsFolder = await projectsFolderOf();
  assert.equal(await readBytes(path.join(projectsFolder, 'missing.md')), null);
  assert.deepEqual(await listFiles(path.join(projectsFolder, 'missing')), []);
  await writeFileIn(projectsFolder, 'b.md', 'b\n');
  await writeFileIn(projectsFolder, path.join('a', 'z.md'), 'z\n');
  await writeFileIn(projectsFolder, path.join('a', 'deeper', 'y.md'), 'y\n');
  assert.deepEqual(await listFiles(projectsFolder), ['a/deeper/y.md', 'a/z.md', 'b.md']);
});

test('a file that cannot be read ends the plan with its error, not as a missing file', async () => {
  const projectsFolder = await projectsFolderOf();
  const claudeMdFolder = path.join(projectsFolder, 'CLAUDE.md');
  await fsp.mkdir(claudeMdFolder);
  await assert.rejects(readBytes(claudeMdFolder), { code: 'EISDIR' });
  await assert.rejects(planOf(configOf(projectsFolder)), { code: 'EISDIR' });
});

test('a byte order mark is kept in CLAUDE.md and dropped from settings.json', async () => {
  const projectsFolder = await projectsFolderOf();
  await writeFileIn(projectsFolder, 'CLAUDE.md', '\uFEFF# Mine\n');
  await writeFileIn(projectsFolder, SETTINGS, '\uFEFF{"model":"x"}\n');
  const writtenAt = afterOf(await planOf(configOf(projectsFolder)));
  assert.ok(writtenAt.get(path.join(projectsFolder, 'CLAUDE.md')).startsWith('\uFEFF'));
  const settings = writtenAt.get(path.join(projectsFolder, SETTINGS));
  assert.equal(settings.startsWith('\uFEFF'), false);
  assert.equal(JSON.parse(settings).model, 'x');
});

test('changesOf keeps only the writes whose bytes differ, with the bytes on disk', async () => {
  const onDisk = new Map([
    ['/same', Buffer.from('same')],
    ['/changed', Buffer.from('old')],
  ]);
  const read = async (filePath) => onDisk.get(filePath) ?? null;
  const writes = [
    { path: '/same', after: 'same' },
    { path: '/new', after: 'new' },
    { path: '/changed', after: 'changed' },
  ];
  assert.deepEqual(await changesOf(writes, read), [
    { path: '/new', after: 'new', before: null },
    { path: '/changed', after: 'changed', before: Buffer.from('old') },
  ]);
});
