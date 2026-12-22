import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT_FILES = ['.gitignore', '.gitattributes', 'LICENSE', 'README.md', 'package.json', 'package-lock.json'];
const ROOT_FOLDERS = ['.github', 'client', 'server'];
const CLIENT_FOLDERS = ['src', 'tests', 'assets'];
const SERVER_FOLDERS = ['src', 'tests', 'assets', 'plugin'];
const PLUGIN_FOLDER = 'software-factory-board';
const PLUGIN_FOLDERS = ['.claude-plugin', 'hooks', 'types', 'tests'];

export function layoutHitsOf(paths) {
  return paths
    .map((path) => ({ path, rule: brokenRuleOf(path) }))
    .filter(({ rule }) => rule !== null);
}

function brokenRuleOf(path) {
  const segments = path.split('/');
  return rootRule(segments) ?? clientRule(segments) ?? serverRule(segments);
}

function rootRule(segments) {
  const allowed = segments.length === 1 ? ROOT_FILES : ROOT_FOLDERS;
  return allowed.includes(segments[0]) ? null : 'L1';
}

function clientRule(segments) {
  if (segments[0] !== 'client') return null;
  return folderRule(segments, 1, CLIENT_FOLDERS, 'L2');
}

function serverRule(segments) {
  if (segments[0] !== 'server') return null;
  return folderRule(segments, 1, SERVER_FOLDERS, 'L3') ?? pluginRule(segments);
}

function pluginRule(segments) {
  if (segments[1] !== 'plugin') return null;
  return folderRule(segments, 2, [PLUGIN_FOLDER], 'L4') ?? folderRule(segments, 3, PLUGIN_FOLDERS, 'L5');
}

function folderRule(segments, depth, allowedFolders, rule) {
  const isFolder = segments.length > depth + 1;
  return isFolder && allowedFolders.includes(segments[depth]) ? null : rule;
}

function trackedPaths() {
  const listing = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
  return listing.split('\0').filter((path) => path !== '');
}

function runLayoutCheck() {
  const hits = layoutHitsOf(trackedPaths());
  if (hits.length === 0) {
    console.log('layout: OK');
    return 0;
  }
  console.log('layout: FAILED');
  for (const { path, rule } of hits) {
    console.log(`${path}: ${rule}`);
  }
  return 1;
}

function isRunAsScript() {
  return (
    process.argv[1] !== undefined &&
    realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(import.meta.url))
  );
}

if (isRunAsScript()) {
  process.exitCode = runLayoutCheck();
}
