import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { loadConfig } from '../config/load.js';
import { launch, targetsOf } from '../launch/run.js';
import { applyPlan, backupStampOf } from './apply.js';
import { checksFolderOf, mustHaveMissesOf } from './checks.js';
import { canOffer, offerFixes } from './fixes.js';
import { configDirOf, projectsFolderProblemOf } from './guards.js';
import { changesOf, installPlanOf } from './install-plan.js';
import { createAsk, createProcesses } from './processes.js';
import {
  askUntilValid,
  configFromAnswers,
  launchQuestionOf,
  parseSetupArgs,
  projectsFolderQuestion,
} from './questions.js';

const CLONE_FOLDER = path.resolve(import.meta.dirname, '..', '..', '..');
const STOP_LINE = 'Setup stopped. Nothing was written to the projects folder.';
const WRITING_STOP_LINE = 'Setup stopped while writing. Run npm run setup again to finish.';
const LAUNCH_NONE = 'none';
const BLANK_FOLDER_PROBLEM = 'Type a folder';

export function depsOf({ env, platform }) {
  const processes = createProcesses({ env, platform });
  return {
    env,
    platform,
    cloneDir: CLONE_FOLDER,
    isTerminal: process.stdin.isTTY === true,
    run: processes.run,
    runInTerminal: processes.runInTerminal,
    exec: processes.run,
    ask: createAsk({ input: process.stdin, output: process.stdout }),
    print: (text) => console.log(text),
    now: () => new Date(),
  };
}

export async function runSetup(argv, deps) {
  const prepared = await prepareOrStop(argv, deps);
  if (prepared.stop !== undefined) {
    return endedBefore(deps.print, prepared.stop);
  }
  if (prepared.flags.dryRun) {
    printWouldLines(prepared, deps.print);
    return launchStepOf(prepared, deps);
  }
  if (!(await writeFiles(prepared, deps))) {
    return 1;
  }
  boardLinesOf(prepared.projectsFolder).forEach(deps.print);
  return launchStepOf(prepared, deps);
}

async function prepareOrStop(argv, deps) {
  try {
    return await prepare(argv, deps);
  } catch (error) {
    return stopOf(messageOf(error));
  }
}

async function prepare(argv, deps) {
  const parsed = parseSetupArgs(argv);
  if (parsed.stop !== undefined) {
    return stopOf(parsed.stop);
  }
  const launchProblem = launchProblemOf(parsed.flags.launch, deps.platform);
  if (launchProblem !== undefined) {
    return stopOf(launchProblem);
  }
  const context = contextOf(parsed.flags, deps);
  const mustHaves = await mustHaveStopOf(context);
  if (mustHaves !== undefined) {
    return mustHaves;
  }
  const folder = await projectsFolderOf(context);
  if (folder.stop !== undefined) {
    return folder;
  }
  return configAndPlanOf(context, folder.folder);
}

function contextOf(flags, deps) {
  const projects = flags.projects === undefined ? undefined : path.resolve(flags.projects);
  const home = homeOf(deps.env, deps.platform);
  return {
    flags,
    deps,
    projects,
    home,
    checksFolder: checksFolderOf({ projects, home, isFolder }),
  };
}

function homeOf(env, platform) {
  return (platform === 'win32' ? env.USERPROFILE : env.HOME) || homedir();
}

function launchProblemOf(target, platform) {
  if (target === undefined || target === LAUNCH_NONE || targetsOf(platform).includes(target)) {
    return undefined;
  }
  const choices = [...targetsOf(platform), LAUNCH_NONE];
  return `${target} is not available on this system. Pick one of: ${choices.join(', ')}.`;
}

async function mustHaveStopOf(context) {
  const { deps, flags, checksFolder } = context;
  const misses = await missesOf(context);
  if (misses.length === 0) {
    return undefined;
  }
  misses.forEach((miss) => deps.print(miss.message));
  if (!mayOfferOf(deps, flags, misses)) {
    return stopOf('');
  }
  const offered = await offerFixes({
    misses,
    ask: deps.ask,
    runInTerminal: deps.runInTerminal,
    print: deps.print,
    cwd: checksFolder,
  });
  if (!offered) {
    return stopOf('');
  }
  const left = await missesOf(context);
  return left.length === 0 ? undefined : stopOf(left.map((miss) => miss.message).join('\n'));
}

function missesOf({ deps, checksFolder }) {
  return mustHaveMissesOf({ run: deps.run, platform: deps.platform, cwd: checksFolder });
}

function mayOfferOf(deps, flags, misses) {
  return deps.isTerminal && !flags.yes && !flags.dryRun && canOffer(misses);
}

async function projectsFolderOf(context) {
  const folder = context.projects ?? (await askProjectsFolder(context.deps));
  if (folder === null) {
    return stopOf('');
  }
  const problem = projectsFolderProblemOf(folder, {
    home: context.home,
    configDir: configDirOf(context.deps.env, context.home),
    cloneDir: context.deps.cloneDir,
    platform: context.deps.platform,
    exists: isFolder,
  });
  return problem ? stopOf(problem) : { folder };
}

async function askProjectsFolder(deps) {
  const answer = await askUntilValid({
    ask: deps.ask,
    print: deps.print,
    question: projectsFolderQuestion,
    accept: acceptFolderOf,
  });
  return answer === null ? null : path.resolve(answer.value);
}

function acceptFolderOf(answer) {
  return answer === '' ? { problem: BLANK_FOLDER_PROBLEM } : { value: answer };
}

async function configAndPlanOf(context, projectsFolder) {
  const { deps, flags } = context;
  const existing = await loadConfig(projectsFolder);
  const built = await configFromAnswers({
    flags,
    ask: deps.ask,
    print: deps.print,
    projectsFolder,
    existing,
  });
  if (built.stop !== undefined) {
    return built;
  }
  const plan = await installPlanOf({ config: built.config, cloneDir: deps.cloneDir, now: deps.now() });
  if (plan.error !== undefined) {
    return stopOf(plan.error);
  }
  const changes = await changesOf(plan.writes);
  return { flags, projectsFolder, config: built.config, plan, changes };
}

function printWouldLines({ plan, changes }, print) {
  const changeOf = new Map(changes.map((change) => [change.path, change]));
  for (const write of plan.writes) {
    const change = changeOf.get(write.path);
    if (change === undefined) {
      print(`Unchanged ${write.path}`);
      continue;
    }
    if (change.before !== null) {
      print(`Would back up ${write.path}`);
    }
    print(`Would write ${write.path}`);
  }
  plan.moves.forEach((move) => print(`Would back up ${move}`));
}

async function writeFiles({ plan, changes, projectsFolder }, deps) {
  try {
    await applyPlan({
      writes: plan.writes,
      changes,
      moves: plan.moves,
      dirs: plan.dirs,
      projectsFolder,
      stamp: backupStampOf(deps.now()),
      print: deps.print,
    });
    return true;
  } catch (error) {
    deps.print(messageOf(error));
    deps.print(WRITING_STOP_LINE);
    return false;
  }
}

function boardLinesOf(projectsFolder) {
  return [
    'Board: in the Orchestrator session type /factory.',
    `Board page: npm run page -- --projects "${projectsFolder}" --open.`,
    `Terminal board: npm run board -- --projects "${projectsFolder}".`,
    `The first session in ${projectsFolder} asks you to trust the folder: accept it, or the rules, agents and Board do not load.`,
  ];
}

async function launchStepOf({ flags, config }, deps) {
  const target = await launchTargetOf(flags, deps);
  if (target === LAUNCH_NONE) {
    return 0;
  }
  try {
    return await launch(target, config, {
      cloneDir: deps.cloneDir,
      platform: deps.platform,
      dryRun: flags.dryRun,
      exec: deps.exec,
      print: deps.print,
    });
  } catch (error) {
    deps.print(messageOf(error));
    return 1;
  }
}

async function launchTargetOf(flags, deps) {
  if (flags.launch !== undefined) {
    return flags.launch;
  }
  if (flags.yes || targetsOf(deps.platform).length === 0) {
    return LAUNCH_NONE;
  }
  const question = launchQuestionOf(deps.platform);
  const answer = await askUntilValid({
    ask: deps.ask,
    print: deps.print,
    question: question.text,
    accept: launchAnswerOf(question),
  });
  return answer === null ? LAUNCH_NONE : answer.value;
}

function launchAnswerOf(question) {
  const choices = Object.keys(question.answers);
  return (answer) =>
    Object.hasOwn(question.answers, answer)
      ? { value: question.answers[answer] }
      : { problem: `Type ${choices.join(', ')}` };
}

function endedBefore(print, text) {
  if (text !== '') {
    print(text);
  }
  print(STOP_LINE);
  return 1;
}

function stopOf(text) {
  return { stop: text };
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

function isFolder(folder) {
  try {
    return statSync(folder).isDirectory();
  } catch {
    return false;
  }
}
