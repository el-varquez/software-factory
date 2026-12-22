import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultConfigOf } from '../../src/config/defaults.js';
import { templateValuesOf } from '../../src/render/values.js';

function configWith(workers) {
  return defaultConfigOf({ projectsFolder: '/work/projects', userName: 'Ana', workers });
}

test('workerList joins with commas and and', () => {
  assert.equal(templateValuesOf(configWith(['W1'])).workerList, 'W1');
  assert.equal(templateValuesOf(configWith(['W1', 'W2'])).workerList, 'W1 and W2');
  assert.equal(templateValuesOf(configWith(['W1', 'W2', 'W3'])).workerList, 'W1, W2 and W3');
});

test('paneLines gives every session its model and effort', () => {
  const values = templateValuesOf(configWith());
  assert.equal(
    values.paneLines,
    [
      '- `claude --name Orchestrator --model sonnet --effort medium`',
      '- `claude --name Adviser --model opus --effort medium`',
      '- `claude --name Worker-1 --model opus --effort medium`',
      '- `claude --name Worker-2 --model opus --effort medium`',
      '- `claude --name Worker-3 --model opus --effort medium`',
      '- `claude --name Reviewer --model opus --effort medium`',
    ].join('\n'),
  );
});

test('builderEffort is the config\'s', () => {
  assert.equal(templateValuesOf(configWith()).builderEffort, 'xhigh');
  const config = configWith();
  config.models.builderEffort = 'low';
  assert.equal(templateValuesOf(config).builderEffort, 'low');
});

test('factoryDir and plansFolder use forward slashes', () => {
  const values = templateValuesOf(configWith());
  assert.equal(values.factoryDir, '/work/projects/.factory');
  assert.equal(values.plansFolder, '/work/projects/plans');
});

test('criticalLines are bullets in order', () => {
  const config = configWith();
  config.critical = ['first rule', 'second rule', 'third rule'];
  assert.equal(templateValuesOf(config).criticalLines, '- first rule\n- second rule\n- third rule');
});

test('every master value key is present', () => {
  const values = templateValuesOf(configWith());
  assert.deepEqual(Object.keys(values).sort(), [
    'builderEffort',
    'builderFixModel',
    'builderModel',
    'criticalLines',
    'docsReviewerModel',
    'factoryDir',
    'firstWorker',
    'laneList',
    'lookupModel',
    'mainBranch',
    'paneLines',
    'planBuilderCriticalModel',
    'planBuilderModel',
    'plansFolder',
    'projectsFolder',
    'reviewerModel',
    'userName',
    'workerCount',
    'workerList',
  ]);
  for (const value of Object.values(values)) {
    assert.equal(typeof value, 'string');
  }
});

test('lanes, workers and models come from the config', () => {
  const config = configWith(['W1', 'W2']);
  Object.assign(config.models, {
    planBuilder: 'pb',
    planBuilderCritical: 'pbc',
    builder: 'b',
    builderFix: 'bf',
    reviewer: 'r',
    docsReviewer: 'dr',
    lookup: 'l',
  });
  const values = templateValuesOf(config);
  assert.equal(values.userName, 'Ana');
  assert.equal(values.mainBranch, 'main');
  assert.equal(values.workerCount, '2');
  assert.equal(values.firstWorker, 'W1');
  assert.equal(values.laneList, 'Orchestrator, Adviser, W1, W2 and Reviewer');
  assert.equal(values.planBuilderModel, 'pb');
  assert.equal(values.planBuilderCriticalModel, 'pbc');
  assert.equal(values.builderModel, 'b');
  assert.equal(values.builderFixModel, 'bf');
  assert.equal(values.reviewerModel, 'r');
  assert.equal(values.docsReviewerModel, 'dr');
  assert.equal(values.lookupModel, 'l');
});
