import { defaultConfigOf } from '../config/defaults.js';
import { configPathOf } from '../config/load.js';
import { validateConfig } from '../config/schema.js';

const DEFAULT_WORKER_COUNT = 3;
const MIN_WORKERS = 1;
const MAX_WORKERS = 6;
const PLACEHOLDER_NAME = 'Name';
const GIVE_NAME_TEXT = 'Give your name with --user-name.';
const WORKER_COUNT_TEXT = `give a number from ${MIN_WORKERS} to ${MAX_WORKERS}`;
const WORKER_COUNT_FLAG_TEXT = `--workers takes a number from ${MIN_WORKERS} to ${MAX_WORKERS}.`;
const LAUNCH_FLAG_TEXT = '--launch takes none, terminal, tmux or desktop.';
const NAME_QUESTION = 'Your name: ';
const WORKER_COUNT_QUESTION = `How many workers? (${MIN_WORKERS}-${MAX_WORKERS}) [${DEFAULT_WORKER_COUNT}]: `;
const MODEL_CHOICES = 'opus, sonnet, haiku or a full model id';
const EFFORT_CHOICES = 'low, medium, high, xhigh or max';
const MODEL_WORDS = ['opus', 'sonnet', 'haiku'];
const EFFORT_WORDS = ['low', 'medium', 'high', 'xhigh', 'max'];
const LAUNCH_TARGETS = ['none', 'terminal', 'tmux', 'desktop'];

export const projectsFolderQuestion = 'Projects folder (the folder your sessions start in): ';

const SESSION_ROLES = [
  { key: 'orchestrator', label: 'the Orchestrator' },
  { key: 'adviser', label: 'the Adviser' },
  { key: 'workers', label: 'the workers' },
  { key: 'reviewer', label: 'the Reviewer' },
];

const VALUE_FLAGS = new Map([
  ['--projects', { key: 'projects', read: plainValue }],
  ['--user-name', { key: 'userName', read: plainValue }],
  ['--workers', { key: 'workers', read: workerCountFlag }],
  ['--worker-names', { key: 'workerNames', read: workerNamesFlag }],
  ['--launch', { key: 'launch', read: launchFlag }],
]);

const SWITCH_FLAGS = new Map([
  ['--yes', 'yes'],
  ['--dry-run', 'dryRun'],
]);

const WINDOWS_LAUNCH = {
  text: 'Where should the sessions open? 1) Windows Terminal 2) Claude Code Desktop 3) Not now',
  answers: { 1: 'terminal', 2: 'desktop', 3: 'none' },
};

const OTHER_PLATFORM_LAUNCH = {
  text: 'Where should the sessions open? 1) Terminal 2) tmux 3) Claude Code Desktop 4) Not now',
  answers: { 1: 'terminal', 2: 'tmux', 3: 'desktop', 4: 'none' },
};

export function parseSetupArgs(argv) {
  const flags = emptyFlags();
  let index = 0;
  while (index < argv.length) {
    const step = readFlagAt(argv, index, flags);
    if (step.stop !== undefined) {
      return { stop: step.stop };
    }
    index = step.next;
  }
  return { flags };
}

export function launchQuestionOf(platform) {
  const question = platform === 'win32' ? WINDOWS_LAUNCH : OTHER_PLATFORM_LAUNCH;
  return { text: `${question.text} `, answers: { ...question.answers } };
}

export async function askUntilValid({ ask, print, question, accept }) {
  for (;;) {
    const answer = await ask(question);
    if (answer === null) {
      return null;
    }
    const result = accept(answer.trim());
    if (result.problem === undefined) {
      return { value: result.value };
    }
    print(`${result.problem}. Try again.`);
  }
}

export async function configFromAnswers({ flags, ask, print, projectsFolder, existing }) {
  if (existing.kind === 'read') {
    return { config: existing.config };
  }
  if (existing.kind === 'invalid') {
    return { stop: stopForInvalidConfig(existing.errors, projectsFolder) };
  }
  const flagsStop = stopForFlags(flags, projectsFolder);
  if (flagsStop !== undefined) {
    return { stop: flagsStop };
  }
  if (flags.yes) {
    return configForYes(flags, projectsFolder);
  }
  const draft = await askAll({ flags, ask, print, projectsFolder });
  if (draft === null) {
    return { stop: '' };
  }
  return finishedConfig(configOfDraft(draft, projectsFolder), projectsFolder);
}

function emptyFlags() {
  return {
    projects: undefined,
    userName: undefined,
    workers: undefined,
    workerNames: undefined,
    yes: false,
    launch: undefined,
    dryRun: false,
  };
}

function readFlagAt(argv, index, flags) {
  const token = argv[index];
  const { name, inlineValue } = splitToken(token);
  if (SWITCH_FLAGS.has(name) && inlineValue === undefined) {
    flags[SWITCH_FLAGS.get(name)] = true;
    return { next: index + 1 };
  }
  if (!VALUE_FLAGS.has(name)) {
    return { stop: `Unknown option ${token}.` };
  }
  const usesNextToken = inlineValue === undefined;
  const text = usesNextToken ? valueTokenAt(argv, index + 1) : inlineValue.trim();
  if (text === undefined || text === '') {
    return { stop: `Give a value after ${name}.` };
  }
  const { key, read } = VALUE_FLAGS.get(name);
  const result = read(text);
  if (result.stop !== undefined) {
    return { stop: result.stop };
  }
  flags[key] = result.value;
  return { next: index + (usesNextToken ? 2 : 1) };
}

function splitToken(token) {
  const equalsAt = token.indexOf('=');
  if (equalsAt === -1) {
    return { name: token, inlineValue: undefined };
  }
  return { name: token.slice(0, equalsAt), inlineValue: token.slice(equalsAt + 1) };
}

function valueTokenAt(argv, index) {
  const token = argv[index];
  if (token === undefined || token.startsWith('--')) {
    return undefined;
  }
  return token.trim();
}

function plainValue(text) {
  return { value: text };
}

function workerCountFlag(text) {
  const count = parseWorkerCount(text);
  return count === undefined ? { stop: WORKER_COUNT_FLAG_TEXT } : { value: count };
}

function workerNamesFlag(text) {
  return { value: namesOf(text) };
}

function launchFlag(text) {
  return LAUNCH_TARGETS.includes(text) ? { value: text } : { stop: LAUNCH_FLAG_TEXT };
}

function parseWorkerCount(text) {
  if (!/^\d+$/.test(text)) {
    return undefined;
  }
  const count = Number(text);
  return count >= MIN_WORKERS && count <= MAX_WORKERS ? count : undefined;
}

function namesOf(text) {
  return text.split(',').map((name) => name.trim());
}

function defaultWorkerNamesOf(count) {
  return Array.from({ length: count }, (_, index) => `Worker-${index + 1}`);
}

function stopForInvalidConfig(errors, projectsFolder) {
  return [...errors, `Fix ${configPathOf(projectsFolder)}, then run setup again.`].join('\n');
}

function stopForFlags(flags, projectsFolder) {
  if (namesCountClashes(flags)) {
    return `--worker-names: give ${flags.workers} names.`;
  }
  const config = configOfFlags(flags, projectsFolder, flags.userName ?? PLACEHOLDER_NAME);
  const errors = validateConfig(config, { configPath: configPathOf(projectsFolder) });
  return errors.length === 0 ? undefined : errors.join('\n');
}

function namesCountClashes({ workers, workerNames }) {
  return workers !== undefined && workerNames !== undefined && workers !== workerNames.length;
}

function workersOfFlags({ workers, workerNames }) {
  if (workerNames !== undefined) {
    return workerNames;
  }
  return defaultWorkerNamesOf(workers ?? DEFAULT_WORKER_COUNT);
}

function configOfFlags(flags, projectsFolder, userName) {
  return defaultConfigOf({ projectsFolder, userName, workers: workersOfFlags(flags) });
}

function configForYes(flags, projectsFolder) {
  if (flags.userName === undefined) {
    return { stop: GIVE_NAME_TEXT };
  }
  return finishedConfig(configOfFlags(flags, projectsFolder, flags.userName), projectsFolder);
}

function finishedConfig(config, projectsFolder) {
  const errors = validateConfig(config, { configPath: configPathOf(projectsFolder) });
  return errors.length === 0 ? { config } : { stop: errors.join('\n') };
}

function configOfDraft({ userName, workers, sessions }, projectsFolder) {
  const config = defaultConfigOf({ projectsFolder, userName, workers });
  config.models.sessions = sessions;
  return config;
}

async function askAll(context) {
  const userName = await nameAnswer(context);
  if (userName === null) {
    return null;
  }
  const workers = await workersAnswer(context, userName);
  if (workers === null) {
    return null;
  }
  const sessions = await sessionsAnswer(context, userName);
  if (sessions === null) {
    return null;
  }
  return { userName, workers, sessions };
}

async function answerOf({ ask, print }, question, accept) {
  const result = await askUntilValid({ ask, print, question, accept });
  return result === null ? null : result.value;
}

async function nameAnswer(context) {
  if (context.flags.userName !== undefined) {
    return context.flags.userName;
  }
  return answerOf(context, NAME_QUESTION, acceptUserName(context.projectsFolder));
}

async function workersAnswer(context, userName) {
  const { flags, projectsFolder } = context;
  if (flags.workerNames !== undefined) {
    return flags.workerNames;
  }
  const count = flags.workers ?? (await answerOf(context, WORKER_COUNT_QUESTION, acceptWorkerCount));
  if (count === null) {
    return null;
  }
  const defaults = defaultWorkerNamesOf(count).join(', ');
  return answerOf(
    context,
    `Worker names, comma-separated [${defaults}]: `,
    acceptWorkerNames({ projectsFolder, userName, count }),
  );
}

async function sessionsAnswer(context, userName) {
  const { models } = defaultConfigOf({ projectsFolder: context.projectsFolder, userName });
  const defaults = models.sessions;
  const sessions = {};
  for (const role of SESSION_ROLES) {
    const setting = await settingAnswer(context, userName, role, defaults[role.key]);
    if (setting === null) {
      return null;
    }
    sessions[role.key] = setting;
  }
  return sessions;
}

async function settingAnswer(context, userName, role, defaultSetting) {
  const { projectsFolder } = context;
  const model = await answerOf(
    context,
    `Model for ${role.label}: ${MODEL_CHOICES} [${defaultSetting.model}]: `,
    acceptSetting({
      projectsFolder,
      userName,
      key: role.key,
      field: 'model',
      words: MODEL_WORDS,
      fallback: defaultSetting.model,
    }),
  );
  if (model === null) {
    return null;
  }
  const effort = await answerOf(
    context,
    `Effort for ${role.label}: ${EFFORT_CHOICES} [${defaultSetting.effort}]: `,
    acceptSetting({
      projectsFolder,
      userName,
      key: role.key,
      field: 'effort',
      words: EFFORT_WORDS,
      fallback: defaultSetting.effort,
    }),
  );
  return effort === null ? null : { model, effort };
}

function acceptUserName(projectsFolder) {
  return (answer) => checkedAnswer(defaultConfigOf({ projectsFolder, userName: answer }), answer);
}

function acceptWorkerCount(answer) {
  if (answer === '') {
    return { value: DEFAULT_WORKER_COUNT };
  }
  const count = parseWorkerCount(answer);
  return count === undefined ? { problem: WORKER_COUNT_TEXT } : { value: count };
}

function acceptWorkerNames({ projectsFolder, userName, count }) {
  return (answer) => {
    const names = answer === '' ? defaultWorkerNamesOf(count) : namesOf(answer);
    if (names.length !== count) {
      return { problem: `give ${count} names` };
    }
    return checkedAnswer(defaultConfigOf({ projectsFolder, userName, workers: names }), names);
  };
}

function acceptSetting({ projectsFolder, userName, key, field, words, fallback }) {
  return (answer) => {
    if (answer === '') {
      return { value: fallback };
    }
    const value = listedWordOr(answer, words);
    const config = defaultConfigOf({ projectsFolder, userName });
    config.models.sessions[key][field] = value;
    return checkedAnswer(config, value);
  };
}

function listedWordOr(answer, words) {
  const lowered = answer.toLowerCase();
  return words.includes(lowered) ? lowered : answer;
}

function checkedAnswer(config, value) {
  const [error] = validateConfig(config);
  return error === undefined ? { value } : { problem: messageOf(error) };
}

function messageOf(error) {
  return error.slice(error.indexOf(': ') + 2);
}
