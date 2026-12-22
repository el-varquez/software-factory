import path from 'node:path';
import { ROLE_NAMES } from './defaults.js';

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const MODEL_NAME_PATTERN = /^[A-Za-z0-9._\[\]-]{1,64}$/;
const MODEL_ALIAS_PATTERN = /^[a-z]{1,32}$/;
const WORKER_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9-]{0,23}$/;
const MAIN_BRANCH_PATTERN = /^(?!-)[A-Za-z0-9._/-]+$/;
const REPO_PATTERN = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

const NOT_A_CONFIG_OBJECT = 'config.json: must be a JSON object';
const MODEL_NAME_TEXT = 'use opus, sonnet, haiku or a full model id (letters, digits and . _ - [ ])';
const MODEL_ALIAS_TEXT = 'use a model alias such as sonnet, not a full id';
const EFFORT_TEXT = 'use low, medium, high, xhigh or max';
const WORKER_NAME_TEXT = 'use a letter first, then letters, digits or -, up to 24 characters';
const MAIN_BRANCH_TEXT = 'use letters, digits, . _ / or -, not starting with -';
const REPO_TEXT = 'use the form owner/repo';
const FOLDER_LOCATION_TEXT = 'must be the folder that holds .factory/config.json';

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAbsoluteText(value) {
  return typeof value === 'string' && path.isAbsolute(value);
}

function isRoleName(name) {
  return ROLE_NAMES.some((role) => role.toLowerCase() === name.toLowerCase());
}

function childPathOf(keyPath, key) {
  return keyPath === '' ? key : `${keyPath}.${key}`;
}

function textMatching(pattern, message) {
  return (value, keyPath) =>
    typeof value === 'string' && pattern.test(value) ? [] : [`${keyPath}: ${message}`];
}

function oneOf(options, message) {
  return (value, keyPath) => (options.includes(value) ? [] : [`${keyPath}: ${message}`]);
}

function exactly(expected) {
  return (value, keyPath) => (value === expected ? [] : [`${keyPath}: must be ${expected}`]);
}

function textOfLength(min, max) {
  return (value, keyPath) => {
    const length = typeof value === 'string' ? [...value].length : 0;
    return length >= min && length <= max
      ? []
      : [`${keyPath}: must be ${min} to ${max} characters`];
  };
}

function integerBetween(min, max) {
  return (value, keyPath) =>
    Number.isInteger(value) && value >= min && value <= max
      ? []
      : [`${keyPath}: must be a whole number from ${min} to ${max}`];
}

function absolutePath(value, keyPath) {
  return isAbsoluteText(value) ? [] : [`${keyPath}: must be an absolute path`];
}

function listOf(itemRule, { min, max = Infinity }) {
  return (value, keyPath) => {
    if (!Array.isArray(value)) {
      return [`${keyPath}: must be a list`];
    }
    const countErrors =
      value.length < min || value.length > max ? [`${keyPath}: must have ${min} to ${max} items`] : [];
    const itemErrors = value.flatMap((item, index) => itemRule(item, `${keyPath}[${index}]`));
    return [...countErrors, ...itemErrors];
  };
}

function workerName(value, keyPath) {
  const formatErrors = textMatching(WORKER_NAME_PATTERN, WORKER_NAME_TEXT)(value, keyPath);
  if (formatErrors.length > 0) {
    return formatErrors;
  }
  return isRoleName(value) ? [`${keyPath}: must not be a role name`] : [];
}

function duplicateNameErrors(names, keyPath) {
  const seen = new Set();
  return names.flatMap((name, index) => {
    if (typeof name !== 'string') {
      return [];
    }
    const folded = name.toLowerCase();
    const repeated = seen.has(folded);
    seen.add(folded);
    return repeated ? [`${keyPath}[${index}]: repeats an earlier name, ignoring case`] : [];
  });
}

function workersRule(value, keyPath) {
  const listErrors = listOf(workerName, { min: 1, max: 6 })(value, keyPath);
  return Array.isArray(value) ? [...listErrors, ...duplicateNameErrors(value, keyPath)] : listErrors;
}

function objectOf(shape) {
  return (value, keyPath) =>
    isObject(value) ? objectErrors(value, shape, keyPath) : [`${keyPath}: must be an object`];
}

function objectErrors(value, shape, keyPath) {
  return [...unknownKeyErrors(value, shape, keyPath), ...fieldErrors(value, shape, keyPath)];
}

function unknownKeyErrors(value, shape, keyPath) {
  return Object.keys(value)
    .filter((key) => !Object.hasOwn(shape, key))
    .map((key) => `${childPathOf(keyPath, key)}: not a known key`);
}

function fieldErrors(value, shape, keyPath) {
  return Object.entries(shape).flatMap(([key, rule]) => {
    const fieldPath = childPathOf(keyPath, key);
    return Object.hasOwn(value, key) ? rule(value[key], fieldPath) : [`${fieldPath}: is required`];
  });
}

function projectsFolderErrors(value, configPath) {
  if (typeof configPath !== 'string' || !isAbsoluteText(value.projectsFolder)) {
    return [];
  }
  const folderOfConfig = path.dirname(path.dirname(configPath));
  const isSameFolder = path.relative(folderOfConfig, value.projectsFolder) === '';
  return isSameFolder ? [] : [`projectsFolder: ${FOLDER_LOCATION_TEXT}`];
}

const modelNameRule = textMatching(MODEL_NAME_PATTERN, MODEL_NAME_TEXT);
const modelAliasRule = textMatching(MODEL_ALIAS_PATTERN, MODEL_ALIAS_TEXT);
const effortRule = oneOf(EFFORTS, EFFORT_TEXT);
const sessionSettingRule = objectOf({ model: modelNameRule, effort: effortRule });

const sessionsRule = objectOf({
  orchestrator: sessionSettingRule,
  adviser: sessionSettingRule,
  workers: sessionSettingRule,
  reviewer: sessionSettingRule,
});

const modelsRule = objectOf({
  sessions: sessionsRule,
  planBuilder: modelNameRule,
  planBuilderCritical: modelAliasRule,
  builder: modelNameRule,
  builderEffort: effortRule,
  builderFix: modelAliasRule,
  reviewer: modelNameRule,
  docsReviewer: modelAliasRule,
  lookup: modelAliasRule,
});

const boardRule = objectOf({
  port: integerBetween(1024, 65535),
  repos: listOf(textMatching(REPO_PATTERN, REPO_TEXT), { min: 0 }),
});

const CONFIG_SHAPE = {
  version: exactly(1),
  userName: textOfLength(1, 60),
  projectsFolder: absolutePath,
  plansFolder: absolutePath,
  mainBranch: textMatching(MAIN_BRANCH_PATTERN, MAIN_BRANCH_TEXT),
  workers: workersRule,
  models: modelsRule,
  critical: listOf(textOfLength(1, 200), { min: 1, max: 12 }),
  board: boardRule,
};

export function validateConfig(value, { configPath } = {}) {
  if (!isObject(value)) {
    return [NOT_A_CONFIG_OBJECT];
  }
  return [...objectErrors(value, CONFIG_SHAPE, ''), ...projectsFolderErrors(value, configPath)];
}
