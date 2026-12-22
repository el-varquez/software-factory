import path from 'node:path';
import { factoryDirOf } from '../config/load.js';
import { laneNamesOf, sessionSettingsOf } from '../config/lanes.js';

export function templateValuesOf(config) {
  const lanes = laneNamesOf(config);
  return {
    userName: config.userName,
    mainBranch: config.mainBranch,
    projectsFolder: toForwardSlashes(config.projectsFolder),
    plansFolder: toForwardSlashes(config.plansFolder),
    factoryDir: toForwardSlashes(factoryDirOf(config.projectsFolder)),
    workerList: joinWords(config.workers),
    workerCount: String(config.workers.length),
    firstWorker: config.workers[0] ?? '',
    laneList: joinWords(lanes),
    paneLines: lanes.map((name) => paneLineOf(config, name)).join('\n'),
    criticalLines: config.critical.map((item) => `- ${item}`).join('\n'),
    planBuilderModel: config.models.planBuilder,
    planBuilderCriticalModel: config.models.planBuilderCritical,
    builderModel: config.models.builder,
    builderEffort: config.models.builderEffort,
    builderFixModel: config.models.builderFix,
    reviewerModel: config.models.reviewer,
    docsReviewerModel: config.models.docsReviewer,
    lookupModel: config.models.lookup,
  };
}

function paneLineOf(config, name) {
  const { model, effort } = sessionSettingsOf(config, name);
  return `- \`claude --name ${name} --model ${model} --effort ${effort}\``;
}

function joinWords(names) {
  if (names.length < 2) {
    return names.join('');
  }
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function toForwardSlashes(filePath) {
  return filePath.split(path.sep).join('/');
}
