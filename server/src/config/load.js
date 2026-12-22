import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { validateConfig } from './schema.js';

export function factoryDirOf(projectsFolder) {
  return path.join(projectsFolder, '.factory');
}

export function configPathOf(projectsFolder) {
  return path.join(factoryDirOf(projectsFolder), 'config.json');
}

export async function loadConfig(projectsFolder) {
  const configPath = configPathOf(projectsFolder);
  const text = await readConfigText(configPath);
  if (text === null) {
    return { kind: 'missing' };
  }
  return parseConfigText(text, configPath);
}

export function configTextOf(config) {
  return `${JSON.stringify(config, null, 2)}\n`;
}

async function readConfigText(configPath) {
  try {
    return await readFile(configPath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

function parseConfigText(text, configPath) {
  let config;
  try {
    config = JSON.parse(text);
  } catch {
    return { kind: 'invalid', errors: ['config.json: not valid JSON'] };
  }
  const errors = validateConfig(config, { configPath });
  return errors.length > 0 ? { kind: 'invalid', errors } : { kind: 'read', config };
}
