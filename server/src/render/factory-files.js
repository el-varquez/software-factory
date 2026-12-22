import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderTemplate } from './template.js';
import { templateValuesOf } from './values.js';

export const FACTORY_IMPORT_LINE = '@.claude/factory/factory.md';

const DEFAULT_TEMPLATES_DIR = fileURLToPath(new URL('../../assets/templates', import.meta.url));
const RULE_NAMES = ['factory.md', 'sessions.md', 'workflow.md', 'critical.md', 'subagents.md'];
const AGENT_NAMES = ['plan-builder.md', 'builder.md', 'pr-reviewer.md'];
const FILE_TARGETS = [
  ...RULE_NAMES.map((name) => ({ templateFolder: 'rules', targetFolder: '.claude/factory', name })),
  ...AGENT_NAMES.map((name) => ({ templateFolder: 'agents', targetFolder: '.claude/agents', name })),
];

export async function factoryFilesOf(config, templatesDir = DEFAULT_TEMPLATES_DIR) {
  const values = templateValuesOf(config);
  return Promise.all(FILE_TARGETS.map((target) => renderedFileOf(target, templatesDir, values)));
}

async function renderedFileOf({ templateFolder, targetFolder, name }, templatesDir, values) {
  const template = await readFile(path.join(templatesDir, templateFolder, name), 'utf8');
  return {
    path: `${targetFolder}/${name}`,
    text: finishedText(renderTemplate(template, values, name)),
  };
}

function finishedText(text) {
  return `${text.replace(/\r\n/g, '\n').trimEnd()}\n`;
}
