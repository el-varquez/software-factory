import path from 'node:path';

export const ROLE_NAMES = Object.freeze(['Orchestrator', 'Adviser', 'Reviewer']);

export const DEFAULT_CRITICAL = Object.freeze([
  'money or other figures people rely on could come out wrong',
  'data could be lost, overwritten or filed in the wrong place',
  'a secret or private data could leak',
  'something live (a deploy, an automation, a form) could break',
  'the spec and the plan disagree, or are silent where there is no safe default',
]);

export function defaultConfigOf({ projectsFolder, userName, workers = ['Worker-1', 'Worker-2', 'Worker-3'] }) {
  return {
    version: 1,
    userName,
    projectsFolder,
    plansFolder: path.join(projectsFolder, 'plans'),
    mainBranch: 'main',
    workers: [...workers],
    models: {
      sessions: {
        orchestrator: { model: 'sonnet', effort: 'medium' },
        adviser: { model: 'opus', effort: 'medium' },
        workers: { model: 'opus', effort: 'medium' },
        reviewer: { model: 'opus', effort: 'medium' },
      },
      planBuilder: 'sonnet',
      planBuilderCritical: 'opus',
      builder: 'haiku',
      builderEffort: 'xhigh',
      builderFix: 'sonnet',
      reviewer: 'sonnet',
      docsReviewer: 'haiku',
      lookup: 'sonnet',
    },
    critical: [...DEFAULT_CRITICAL],
    board: { port: 4317, repos: [] },
  };
}
