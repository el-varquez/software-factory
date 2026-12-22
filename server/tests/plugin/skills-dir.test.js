import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { configPathOf, configTextOf, factoryDirOf } from '../../src/config/load.js';

const SUPPRESSED_NOTE = 'project-scope-suppressed-untrusted';

let root;

after(async () => {
  if (root) {
    await rm(root, { recursive: true, force: true });
  }
});

function forwardSlashes(text) {
  return text.replaceAll('\\', '/');
}

function redactTemp(text, tempRoot) {
  const jsonEscapedRoot = JSON.stringify(tempRoot).slice(1, -1);
  return text.replaceAll(jsonEscapedRoot, '<tmp>').replaceAll(forwardSlashes(tempRoot), '<tmp>');
}

async function installPluginCopy(projects) {
  const source = fileURLToPath(new URL('../../plugin/software-factory-board/', import.meta.url));
  const target = path.join(projects, '.claude', 'skills', 'software-factory-board');
  await mkdir(path.join(target, '.claude-plugin'), { recursive: true });
  await copyFile(
    path.join(source, '.claude-plugin', 'plugin.json'),
    path.join(target, '.claude-plugin', 'plugin.json'),
  );
  await cp(path.join(source, 'hooks'), path.join(target, 'hooks'), { recursive: true });
  await cp(path.join(source, 'types'), path.join(target, 'types'), { recursive: true });
}

async function writeProjectSettings(projects) {
  const settings = { env: { FACTORY_DIR: forwardSlashes(factoryDirOf(projects)) } };
  await mkdir(path.join(projects, '.claude'), { recursive: true });
  await writeFile(path.join(projects, '.claude', 'settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
}

async function writeFactoryConfig(projects) {
  const config = defaultConfigOf({ projectsFolder: projects, userName: 'Ana' });
  await mkdir(factoryDirOf(projects), { recursive: true });
  await writeFile(configPathOf(projects), configTextOf(config));
}

function listPlugins(projects, home, claudeConfig) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: claudeConfig };
  delete env.CLAUDE_CODE_PLUGIN_DIRS;
  delete env.FACTORY_DIR;
  return spawnSync('claude plugin list --json', { shell: true, encoding: 'utf8', cwd: projects, env });
}

test(
  'claude discovers the plugin copy in a project\'s skills folder',
  { skip: process.env.PLUGIN_PROOF !== '1' },
  async (t) => {
    root = await mkdtemp(path.join(os.tmpdir(), 'skills-dir-'));
    const projects = path.join(root, 'projects');
    const home = path.join(root, 'home');
    const claudeConfig = path.join(root, 'claude-config');
    await Promise.all([projects, home, claudeConfig].map((dir) => mkdir(dir)));

    await installPluginCopy(projects);
    await writeProjectSettings(projects);
    await writeFactoryConfig(projects);

    const result = listPlugins(projects, home, claudeConfig);
    assert.equal(result.status, 0, `claude plugin list --json exited with ${result.status}: ${result.stderr}`);

    const entries = JSON.parse(result.stdout);
    const entry = entries.find((candidate) => candidate.id.endsWith('@skills-dir'));
    assert.ok(entry, `no @skills-dir entry; listed ids: ${entries.map((candidate) => candidate.id).join(', ')}`);
    assert.equal(entry.scope, 'project');
    assert.ok(
      entry.noteDetails?.some((note) => note.type === SUPPRESSED_NOTE),
      `no ${SUPPRESSED_NOTE} note in ${JSON.stringify(entry.noteDetails)}`,
    );

    t.diagnostic(redactTemp(JSON.stringify(entry), root));
  },
);
