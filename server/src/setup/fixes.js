import { askUntilValid } from './questions.js';

const PLUGIN_MARKETPLACE = 'anthropics/claude-plugins-official';
const YES_ANSWERS = new Set(['y', 'yes']);
const LINE_BREAK = /[\r\n]/;
const BLANK_PROBLEM = 'This cannot be blank';
const LINE_BREAK_PROBLEM = 'This cannot hold a line break';

export const FIXES = [
  { key: 'claude-signed-out', file: 'claude', args: ['auth', 'login'] },
  { key: 'gh-signed-out', file: 'gh', args: ['auth', 'login'] },
  {
    key: 'superpowers',
    file: 'claude',
    args: ['plugin', 'install', 'superpowers', '--marketplace', PLUGIN_MARKETPLACE],
  },
  {
    key: 'mattpocock-skills',
    file: 'claude',
    args: ['plugin', 'install', 'mattpocock-skills', '--marketplace', PLUGIN_MARKETPLACE],
  },
  {
    key: 'git-name',
    file: 'git',
    args: ['config', '--global', 'user.name'],
    question: 'Your name for git commits: ',
  },
  {
    key: 'git-email',
    file: 'git',
    args: ['config', '--global', 'user.email'],
    question: 'Your email for git commits: ',
  },
];

export function canOffer(misses) {
  return misses.length > 0 && misses.every((miss) => FIXES.some((fix) => fix.key === miss.key));
}

export async function offerFixes({ misses, ask, runInTerminal, print, cwd }) {
  if (!canOffer(misses)) {
    return false;
  }
  for (const fix of fixesFor(misses)) {
    if (!(await offerOf({ fix, ask, runInTerminal, print, cwd }))) {
      print(messageOf(misses, fix.key));
      return false;
    }
  }
  return true;
}

function fixesFor(misses) {
  return FIXES.filter((fix) => misses.some((miss) => miss.key === fix.key));
}

function messageOf(misses, key) {
  return misses.find((miss) => miss.key === key).message;
}

async function offerOf({ fix, ask, runInTerminal, print, cwd }) {
  if (fix.question === undefined) {
    return confirmAndRun({
      fix,
      args: fix.args,
      shown: [fix.file, ...fix.args],
      ask,
      runInTerminal,
      cwd,
    });
  }
  const typed = await askUntilValid({ ask, print, question: fix.question, accept: acceptTextOf });
  if (typed === null) {
    return false;
  }
  return confirmAndRun({
    fix,
    args: [...fix.args, typed.value],
    shown: [fix.file, ...fix.args, `"${typed.value}"`],
    ask,
    runInTerminal,
    cwd,
  });
}

function acceptTextOf(answer) {
  if (answer === '') {
    return { problem: BLANK_PROBLEM };
  }
  if (LINE_BREAK.test(answer)) {
    return { problem: LINE_BREAK_PROBLEM };
  }
  return { value: answer };
}

async function confirmAndRun({ fix, args, shown, ask, runInTerminal, cwd }) {
  const answer = await ask(`Run it now? ${shown.join(' ')} [y/N] `);
  if (!isYes(answer)) {
    return false;
  }
  return (await runInTerminal(fix.file, args, { cwd })) === 0;
}

function isYes(answer) {
  return answer !== null && YES_ANSWERS.has(answer.trim().toLowerCase());
}
