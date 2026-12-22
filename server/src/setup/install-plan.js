import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { configPathOf, configTextOf, factoryDirOf } from '../config/load.js';
import { factoryFilesOf } from '../render/factory-files.js';
import { claudeMdAfter } from './claude-md.js';
import { settingsAfter } from './settings.js';

const PLUGIN_NAME = 'software-factory-board';
const PLUGIN_MANIFEST = '.claude-plugin/plugin.json';
const PLUGIN_FOLDERS = ['hooks/', 'types/'];
const NUL_CHARACTER = '\u0000';

export async function readBytes(filePath) {
  try {
    return await readFile(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export async function listFiles(folder) {
  return (await filesBelow(folder, '')).sort();
}

export async function installPlanOf({ config, cloneDir, read = readBytes, list = listFiles, now = new Date() }) {
  const textEdits = await textEditsOf(config, read);
  if (textEdits.error) {
    return { error: textEdits.error };
  }
  const plugin = await pluginCopyOf({ projectsFolder: config.projectsFolder, cloneDir, read, list });
  if (plugin.error) {
    return { error: plugin.error };
  }
  const configFile = await configWriteOf(config, read);
  const rendered = await renderedWritesOf(config);
  const status = await statusWritesOf({ projectsFolder: config.projectsFolder, now, read });
  return {
    writes: [configFile, ...rendered, ...textEdits.writes, ...status, ...plugin.writes],
    dirs: [path.join(factoryDirOf(config.projectsFolder), 'lanes'), config.plansFolder],
    moves: plugin.moves,
  };
}

export async function changesOf(writes, read = readBytes) {
  const changes = await Promise.all(writes.map((write) => changeOf(write, read)));
  return changes.filter((change) => change !== null);
}

async function changeOf(write, read) {
  const before = await read(write.path);
  if (before !== null && Buffer.compare(before, Buffer.from(write.after)) === 0) {
    return null;
  }
  return { ...write, before };
}

async function filesBelow(folder, prefix) {
  const entries = await readEntries(path.join(folder, prefix));
  const nested = await Promise.all(entries.map((entry) => entryFilesOf(folder, prefix, entry)));
  return nested.flat();
}

async function entryFilesOf(folder, prefix, entry) {
  const relativePath = `${prefix}${entry.name}`;
  if (entry.isDirectory()) {
    return filesBelow(folder, `${relativePath}/`);
  }
  return entry.isFile() ? [relativePath] : [];
}

async function readEntries(folder) {
  try {
    return await readdir(folder, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function textEditsOf(config, read) {
  const claudeMdPath = path.join(config.projectsFolder, 'CLAUDE.md');
  const settingsPath = path.join(config.projectsFolder, '.claude', 'settings.json');
  const claudeMd = await decodedTextOf(claudeMdPath, read);
  if (claudeMd.error) {
    return claudeMd;
  }
  const settings = await decodedTextOf(settingsPath, read);
  if (settings.error) {
    return settings;
  }
  const settingsResult = settingsAfter(
    settings.text,
    forwardSlashesOf(factoryDirOf(config.projectsFolder)),
    settingsPath,
  );
  if (settingsResult.error) {
    return { error: settingsResult.error };
  }
  return {
    writes: [
      ...writeOf(claudeMdPath, claudeMdAfter(claudeMd.text)),
      ...writeOf(settingsPath, settingsResult.text),
    ],
  };
}

async function decodedTextOf(filePath, read) {
  const bytes = await read(filePath);
  if (bytes === null) {
    return { text: null };
  }
  const text = utf8TextOf(bytes);
  return text === null ? { error: notUtf8MessageOf(filePath) } : { text };
}

function utf8TextOf(bytes) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return text.includes(NUL_CHARACTER) ? null : text;
  } catch {
    return null;
  }
}

function notUtf8MessageOf(filePath) {
  return `${filePath} is not UTF-8 text. Save it as UTF-8, then run setup again.`;
}

function writeOf(filePath, after) {
  return after === null ? [] : [{ path: filePath, after }];
}

function forwardSlashesOf(filePath) {
  return filePath.split(path.sep).join('/');
}

async function configWriteOf(config, read) {
  const configPath = configPathOf(config.projectsFolder);
  const onDisk = await read(configPath);
  return { path: configPath, after: onDisk ?? configTextOf(config) };
}

async function renderedWritesOf(config) {
  const files = await factoryFilesOf(config);
  return files.map((file) => ({ path: path.join(config.projectsFolder, file.path), after: file.text }));
}

async function statusWritesOf({ projectsFolder, now, read }) {
  const statusPath = path.join(factoryDirOf(projectsFolder), 'status.json');
  const onDisk = await read(statusPath);
  return onDisk === null ? [{ path: statusPath, after: statusTextOf(now) }] : [];
}

function statusTextOf(now) {
  const status = { updatedAt: now.toISOString(), slot: null, queue: [], recent: [] };
  return `${JSON.stringify(status, null, 2)}\n`;
}

async function pluginCopyOf({ projectsFolder, cloneDir, read, list }) {
  const sourceDir = path.join(cloneDir, 'server', 'plugin', PLUGIN_NAME);
  const copyDir = path.join(projectsFolder, '.claude', 'skills', PLUGIN_NAME);
  const copiedFiles = (await list(sourceDir)).filter(isCopiedFile);
  if (!copiedFiles.includes(PLUGIN_MANIFEST)) {
    return { error: incompletePluginMessageOf(sourceDir) };
  }
  const writes = [];
  for (const relativePath of copiedFiles) {
    const bytes = await read(path.join(sourceDir, relativePath));
    if (bytes === null) {
      return { error: incompletePluginMessageOf(sourceDir) };
    }
    writes.push({ path: path.join(copyDir, relativePath), after: bytes });
  }
  const installedFiles = await list(copyDir);
  const moves = installedFiles
    .filter((relativePath) => isInCopiedFolder(relativePath) && !copiedFiles.includes(relativePath))
    .map((relativePath) => path.join(copyDir, relativePath));
  return { writes, moves };
}

function isCopiedFile(relativePath) {
  return relativePath === PLUGIN_MANIFEST || isInCopiedFolder(relativePath);
}

function isInCopiedFolder(relativePath) {
  return PLUGIN_FOLDERS.some((folder) => relativePath.startsWith(folder));
}

function incompletePluginMessageOf(sourceDir) {
  return `The plugin in ${sourceDir} is incomplete. Pull the clone again, then run setup again.`;
}
