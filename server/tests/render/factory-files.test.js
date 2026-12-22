import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { scanText } from '../../src/checks/scan.js';
import { DEFAULT_CRITICAL, defaultConfigOf } from '../../src/config/defaults.js';
import { FACTORY_IMPORT_LINE, factoryFilesOf } from '../../src/render/factory-files.js';

const FACTORY_FOLDER = '.claude/factory';
const AGENTS_FOLDER = '.claude/agents';
const FACTORY_PATH = `${FACTORY_FOLDER}/factory.md`;
const SESSIONS_PATH = `${FACTORY_FOLDER}/sessions.md`;
const WORKFLOW_PATH = `${FACTORY_FOLDER}/workflow.md`;
const CRITICAL_PATH = `${FACTORY_FOLDER}/critical.md`;
const SUBAGENTS_PATH = `${FACTORY_FOLDER}/subagents.md`;
const PLAN_BUILDER_PATH = `${AGENTS_FOLDER}/plan-builder.md`;
const BUILDER_PATH = `${AGENTS_FOLDER}/builder.md`;
const PR_REVIEWER_PATH = `${AGENTS_FOLDER}/pr-reviewer.md`;
const EXPECTED_PATHS = [
  FACTORY_PATH,
  SESSIONS_PATH,
  WORKFLOW_PATH,
  CRITICAL_PATH,
  SUBAGENTS_PATH,
  PLAN_BUILDER_PATH,
  BUILDER_PATH,
  PR_REVIEWER_PATH,
];
const AGENT_PATHS = [PLAN_BUILDER_PATH, BUILDER_PATH, PR_REVIEWER_PATH];
const RULE_FILES = ['sessions.md', 'workflow.md', 'critical.md', 'subagents.md'];
const MODEL_RULES = [
  'plan builders run on modela.',
  'Two exceptions run on modelb:',
  'builders run on modelc at low effort',
  'the next fixes run on modeld.',
  'reviewers run on modele, or on modelf for a docs-only PR.',
  'lookups run on modelg.',
  'raise a docs-only reviewer to modele,',
];
const CI_RULES = [
  '- Green CI: at least two minutes after the PR is marked ready, `gh pr checks <n> -R <owner>/<repo>` shows',
  'every check has finished, none has failed or been cancelled, and at least one of them built or tested the code.',
  '- Not CI: a check that was skipped, or one that does not build or test the code',
  '- No CI: when, at least two minutes after the PR is marked ready, no check for that head builds or tests the code',
  'and merges on PASS when all of them passed and no other check has failed or been cancelled.',
  '- No tests either: after the same two minutes, the Reviewer merges on PASS when no check has failed or been cancelled',
];
const MODEL_WORDS = ['opus', 'sonnet', 'haiku'];
const REMOVED_ITEMS = [
  'design reference',
  'design system',
  'prototype',
  'vault',
  'morning',
  'chrome',
  'dependabot',
  'release-please',
  'make checks',
  'attribution',
  'client/',
  'server/',
];
const SPRINT_PIECE_KEYS = ['branch', 'name', 'repo', 'wave'];
const REPO_NAME = /^[\w.-]+\/[\w.-]+$/;
const ZONE_ENDING = /(?:Z|[+-]\d{2}:\d{2})$/;
const JSON_BLOCK = /^```json\n([\s\S]*?)\n```$/gm;
const FENCE_LINES = ['```json', '```', '```json', '```'];

function configOf(workers = ['Worker-1', 'Worker-2']) {
  return defaultConfigOf({ projectsFolder: '/work/projects', userName: 'Ana', workers });
}

function modelConfig() {
  const config = configOf();
  Object.assign(config.models, {
    planBuilder: 'modela',
    planBuilderCritical: 'modelb',
    builder: 'modelc',
    builderFix: 'modeld',
    reviewer: 'modele',
    docsReviewer: 'modelf',
    lookup: 'modelg',
    builderEffort: 'low',
  });
  return config;
}

function textAt(files, filePath) {
  const file = files.find((entry) => entry.path === filePath);
  assert.ok(file, `${filePath} is rendered`);
  return file.text;
}

function linesOf(text) {
  return text.split('\n');
}

function assertHolds(text, fragment, filePath) {
  assert.ok(text.includes(fragment), `${filePath} holds "${fragment}"`);
}

function frontmatterOf(text) {
  const lines = linesOf(text);
  assert.equal(lines[0], '---', 'frontmatter opens with ---');
  const closing = lines.indexOf('---', 1);
  return Object.fromEntries(lines.slice(1, closing).map(fieldOf));
}

function fieldOf(line) {
  const colon = line.indexOf(':');
  return [line.slice(0, colon), line.slice(colon + 1).trim()];
}

function assertSessionsCarryConfig(sessions) {
  for (const fragment of [
    'Ana',
    'Worker-1 and Worker-2',
    '`claude --name Orchestrator --model sonnet --effort medium`',
    '`claude --name Worker-2 --model opus --effort medium`',
  ]) {
    assertHolds(sessions, fragment, SESSIONS_PATH);
  }
}

function assertWorkflowCarriesConfig(workflow) {
  for (const fragment of [
    '/work/projects/plans',
    '/work/projects/.factory/sprint.json',
    '/work/projects/.factory/status.json',
    'mattpocock-skills:pr',
    '--merge',
  ]) {
    assertHolds(workflow, fragment, WORKFLOW_PATH);
  }
  assert.ok(!workflow.includes('--admin'), `${WORKFLOW_PATH} holds no --admin`);
}

function assertCriticalCarriesDefaults(critical) {
  const lines = linesOf(critical);
  for (const item of DEFAULT_CRITICAL) {
    assert.ok(lines.includes(`- ${item}`), `${CRITICAL_PATH} holds "${item}"`);
  }
}

function assertSubagentsCarryModels(subagents) {
  for (const fragment of MODEL_RULES) {
    assertHolds(subagents, fragment, SUBAGENTS_PATH);
  }
  const lower = subagents.toLowerCase();
  for (const word of MODEL_WORDS) {
    assert.ok(!lower.includes(word), `${SUBAGENTS_PATH} holds no ${word}`);
  }
}

function exampleNamed(blocks, key) {
  const block = blocks.find((candidate) => Object.hasOwn(candidate, key));
  assert.ok(block, `workflow.md holds an example with ${key}`);
  return block;
}

async function exampleBlocks() {
  const workflow = textAt(await factoryFilesOf(configOf()), WORKFLOW_PATH);
  assert.deepEqual(
    linesOf(workflow).filter((line) => line.startsWith('```')),
    FENCE_LINES,
  );
  return [...workflow.matchAll(JSON_BLOCK)].map((match) => JSON.parse(match[1]));
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isText(value) {
  return typeof value === 'string';
}

function isNonEmptyText(value) {
  return isText(value) && value.trim() !== '';
}

function isNonEmptyListOf(value, isItem) {
  return Array.isArray(value) && value.length > 0 && value.every(isItem);
}

function isListOf(value, isItem) {
  return Array.isArray(value) && value.every(isItem);
}

function hasExactKeys(object, keys) {
  const actual = Object.keys(object).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function isRepoName(value) {
  return isText(value) && REPO_NAME.test(value);
}

function isWholeWave(value) {
  return Number.isInteger(value) && value >= 1;
}

function isSprintPiece(piece) {
  return (
    isPlainObject(piece) &&
    hasExactKeys(piece, SPRINT_PIECE_KEYS) &&
    isNonEmptyText(piece.name) &&
    isNonEmptyText(piece.branch) &&
    isRepoName(piece.repo) &&
    isWholeWave(piece.wave)
  );
}

function isSprintShape(sprint) {
  return isPlainObject(sprint) && isText(sprint.name) && isNonEmptyListOf(sprint.pieces, isSprintPiece);
}

function isDateText(value) {
  return isText(value) && !Number.isNaN(Date.parse(value));
}

function isZonedTime(value) {
  return isDateText(value) && ZONE_ENDING.test(value);
}

function isHolderEntry(entry) {
  return isPlainObject(entry) && isText(entry.holder) && isText(entry.what);
}

function isSlotOrNull(slot) {
  return slot === null || isHolderEntry(slot);
}

function isRecentEntry(entry) {
  return isPlainObject(entry) && isText(entry.who) && isText(entry.what) && isZonedTime(entry.at);
}

function isStatusShape(status) {
  return (
    isPlainObject(status) &&
    isDateText(status.updatedAt) &&
    isSlotOrNull(status.slot) &&
    isListOf(status.queue, isHolderEntry) &&
    isNonEmptyListOf(status.recent, isRecentEntry)
  );
}

test('renders the eight files at their paths', async () => {
  const files = await factoryFilesOf(configOf());
  assert.deepEqual(files.map((file) => file.path), EXPECTED_PATHS);
  for (const file of files) {
    assert.ok(file.text.endsWith('\n'), `${file.path} ends with a newline`);
    assert.ok(!file.text.endsWith('\n\n'), `${file.path} ends with one newline`);
  }
});

test('no rendered file holds a placeholder', async () => {
  for (const file of await factoryFilesOf(configOf())) {
    assert.ok(!file.text.includes('{{'), `${file.path} holds a placeholder`);
  }
});

test('factory.md imports the four rule files', async () => {
  const lines = linesOf(textAt(await factoryFilesOf(configOf()), FACTORY_PATH));
  for (const ruleFile of RULE_FILES) {
    assert.ok(lines.includes(`@${ruleFile}`), `${FACTORY_PATH} imports ${ruleFile} on its own line`);
  }
  assert.equal(FACTORY_IMPORT_LINE, '@.claude/factory/factory.md');
});

test('the rules carry the config', async () => {
  const files = await factoryFilesOf(configOf());
  assertSessionsCarryConfig(textAt(files, SESSIONS_PATH));
  assertWorkflowCarriesConfig(textAt(files, WORKFLOW_PATH));
  assertCriticalCarriesDefaults(textAt(files, CRITICAL_PATH));
  assertSubagentsCarryModels(textAt(await factoryFilesOf(modelConfig()), SUBAGENTS_PATH));
});

test('the rules hold today\'s subagent rules', async () => {
  const files = await factoryFilesOf(configOf());
  const subagents = textAt(files, SUBAGENTS_PATH);
  for (const phrase of ['never resumed', 'never redoes the slice', 'gives every verdict']) {
    assertHolds(subagents, phrase, SUBAGENTS_PATH);
  }
  assertHolds(textAt(files, PLAN_BUILDER_PATH), 'fixes only those gaps', PLAN_BUILDER_PATH);
});

test('workflow.md says what counts as green CI and how a PR merges without it', async () => {
  const workflow = textAt(await factoryFilesOf(configOf()), WORKFLOW_PATH);
  for (const fragment of CI_RULES) {
    assertHolds(workflow, fragment, WORKFLOW_PATH);
  }
});

test('agent frontmatter carries the config', async () => {
  const files = await factoryFilesOf(configOf());
  assert.equal(frontmatterOf(textAt(files, PLAN_BUILDER_PATH)).model, 'sonnet');
  const builder = frontmatterOf(textAt(files, BUILDER_PATH));
  assert.equal(builder.tools, 'Read, Grep, Glob, Edit, Write');
  assert.equal(builder.model, 'haiku');
  assert.equal(builder.effort, 'xhigh');
  const reviewer = frontmatterOf(textAt(files, PR_REVIEWER_PATH));
  assert.equal(reviewer.tools, 'Read, Grep, Glob, Bash');
  assert.equal(reviewer.model, 'sonnet');
  for (const agentPath of AGENT_PATHS) {
    assert.equal(frontmatterOf(textAt(files, agentPath)).name, path.posix.basename(agentPath, '.md'));
  }
  const lowEffort = configOf();
  lowEffort.models.builderEffort = 'low';
  assert.equal(frontmatterOf(textAt(await factoryFilesOf(lowEffort), BUILDER_PATH)).effort, 'low');
});

test('plan-builder.md names each model in its place', async () => {
  const planBuilder = textAt(await factoryFilesOf(modelConfig()), PLAN_BUILDER_PATH);
  assert.equal(frontmatterOf(planBuilder).model, 'modela');
  for (const fragment of [
    'every slice goes to a `builder` on modelc at low effort',
    "The PR's reviewer runs on modele, or on modelf for a docs-only PR.",
  ]) {
    assertHolds(planBuilder, fragment, PLAN_BUILDER_PATH);
  }
});

test('a changed config changes the files', async () => {
  const sessions = textAt(await factoryFilesOf(configOf(['A'])), SESSIONS_PATH);
  assertHolds(sessions, 'claude --name A --model', SESSIONS_PATH);
  assert.ok(!sessions.includes('Worker-1'), `${SESSIONS_PATH} holds no Worker-1`);
});

test('one worker reads as a sentence', async () => {
  const sessions = textAt(await factoryFilesOf(configOf(['Solo'])), SESSIONS_PATH);
  assertHolds(sessions, 'Workers: Solo.', SESSIONS_PATH);
  assert.ok(!sessions.includes('are the workers'), `${SESSIONS_PATH} holds no "are the workers"`);
});

test('rendered files pass the privacy rules', async () => {
  for (const file of await factoryFilesOf(configOf())) {
    const hits = scanText({ source: file.path, text: file.text }, { privateTerms: [], login: 'ana-dev' });
    assert.deepEqual(hits, [], file.path);
  }
});

test('no removed item appears', async () => {
  for (const file of await factoryFilesOf(configOf())) {
    const lower = file.text.toLowerCase();
    for (const item of REMOVED_ITEMS) {
      assert.ok(!lower.includes(item), `${file.path} holds "${item}"`);
    }
  }
});

test('the example sprint.json has the shape the Board reads', async () => {
  const sprint = exampleNamed(await exampleBlocks(), 'pieces');
  assert.equal(isSprintShape(sprint), true);
  const waveZero = structuredClone(sprint);
  waveZero.pieces[0].wave = 0;
  assert.equal(isSprintShape(waveZero), false);
});

test('the example status.json has the shape the Board reads', async () => {
  const status = exampleNamed(await exampleBlocks(), 'recent');
  assert.equal(isStatusShape(status), true);
  const plainRecent = structuredClone(status);
  plainRecent.recent[0] = 'plain text';
  assert.equal(isStatusShape(plainRecent), false);
});
