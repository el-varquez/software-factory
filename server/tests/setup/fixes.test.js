import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { canOffer, offerFixes } from '../../src/setup/fixes.js';

const CWD = path.join(os.tmpdir(), 'ana-setup');
const CLAUDE_LOGIN_PROMPT = 'Run it now? claude auth login [y/N] ';
const SUPERPOWERS = 'claude plugin install superpowers --marketplace anthropics/claude-plugins-official';
const MATTPOCOCK_SKILLS =
  'claude plugin install mattpocock-skills --marketplace anthropics/claude-plugins-official';

function missOf(key) {
  return { key, message: `Message for ${key}.` };
}

function sessionOf({ answers = [], codes = [] } = {}) {
  const queue = [...answers];
  const exitCodes = [...codes];
  const session = { events: [], printed: [], runs: [] };
  session.ask = async (question) => {
    session.events.push(['ask', question]);
    if (queue.length === 0) {
      throw new Error(`No answer left for: ${question}`);
    }
    return queue.shift();
  };
  session.runInTerminal = async (file, args, options) => {
    session.runs.push({ file, args, options });
    session.events.push(['run', [file, ...args].join(' ')]);
    return exitCodes.length > 0 ? exitCodes.shift() : 0;
  };
  session.print = (line) => session.printed.push(line);
  return session;
}

function offer(session, keys) {
  return offerFixes({
    misses: keys.map(missOf),
    ask: session.ask,
    runInTerminal: session.runInTerminal,
    print: session.print,
    cwd: CWD,
  });
}

function questionsOf(events) {
  return events.filter(([kind]) => kind === 'ask').map(([, question]) => question);
}

test('the offers come one at a time in the table\'s order', async () => {
  const session = sessionOf({ answers: ['y', 'y', 'y', 'y', 'Ana', 'y', 'ana@example.com', 'y'] });
  const keys = [
    'git-email',
    'git-name',
    'mattpocock-skills',
    'superpowers',
    'gh-signed-out',
    'claude-signed-out',
  ];
  assert.equal(await offer(session, keys), true);
  assert.deepEqual(session.events, [
    ['ask', CLAUDE_LOGIN_PROMPT],
    ['run', 'claude auth login'],
    ['ask', 'Run it now? gh auth login [y/N] '],
    ['run', 'gh auth login'],
    ['ask', `Run it now? ${SUPERPOWERS} [y/N] `],
    ['run', SUPERPOWERS],
    ['ask', `Run it now? ${MATTPOCOCK_SKILLS} [y/N] `],
    ['run', MATTPOCOCK_SKILLS],
    ['ask', 'Your name for git commits: '],
    ['ask', 'Run it now? git config --global user.name "Ana" [y/N] '],
    ['run', 'git config --global user.name Ana'],
    ['ask', 'Your email for git commits: '],
    ['ask', 'Run it now? git config --global user.email "ana@example.com" [y/N] '],
    ['run', 'git config --global user.email ana@example.com'],
  ]);
});

test('each offer shows its exact command', async () => {
  const cases = [
    ['claude-signed-out', CLAUDE_LOGIN_PROMPT],
    ['gh-signed-out', 'Run it now? gh auth login [y/N] '],
    ['superpowers', `Run it now? ${SUPERPOWERS} [y/N] `],
    ['mattpocock-skills', `Run it now? ${MATTPOCOCK_SKILLS} [y/N] `],
  ];
  for (const [key, prompt] of cases) {
    const session = sessionOf({ answers: ['n'] });
    await offer(session, [key]);
    assert.deepEqual(questionsOf(session.events), [prompt]);
  }
});

test('enter is a no', async () => {
  for (const answer of ['', 'n', 'yeah', null]) {
    const session = sessionOf({ answers: [answer] });
    assert.equal(await offer(session, ['claude-signed-out', 'gh-signed-out']), false);
    assert.deepEqual(questionsOf(session.events), [CLAUDE_LOGIN_PROMPT]);
    assert.equal(session.runs.length, 0);
    assert.deepEqual(session.printed, [missOf('claude-signed-out').message]);
  }
});

test('y and yes run it in any case', async () => {
  for (const answer of ['y', 'Y', 'yes', 'YES', ' Yes ']) {
    const session = sessionOf({ answers: [answer] });
    assert.equal(await offer(session, ['gh-signed-out']), true);
    assert.deepEqual(
      session.runs.map(({ file, args }) => [file, args]),
      [['gh', ['auth', 'login']]],
    );
  }
});

test('a command that fails prints its message and ends the offers', async () => {
  const session = sessionOf({ answers: ['y', 'y'], codes: [1] });
  assert.equal(await offer(session, ['claude-signed-out', 'gh-signed-out']), false);
  assert.deepEqual(questionsOf(session.events), [CLAUDE_LOGIN_PROMPT]);
  assert.deepEqual(session.printed, [missOf('claude-signed-out').message]);
});

test('a blank answer and one with a line break are explained and asked again', async () => {
  const session = sessionOf({ answers: ['   ', 'Ana\nBob', ' Ana ', 'y'] });
  assert.equal(await offer(session, ['git-name']), true);
  assert.deepEqual(session.printed, [
    'This cannot be blank. Try again.',
    'This cannot hold a line break. Try again.',
  ]);
  assert.deepEqual(questionsOf(session.events), [
    'Your name for git commits: ',
    'Your name for git commits: ',
    'Your name for git commits: ',
    'Run it now? git config --global user.name "Ana" [y/N] ',
  ]);
  assert.deepEqual(session.runs[0].args, ['config', '--global', 'user.name', 'Ana']);
});

test('the git question shows the command with the typed text before it runs', async () => {
  const session = sessionOf({ answers: ['ana@example.com', 'y'] });
  assert.equal(await offer(session, ['git-email']), true);
  assert.deepEqual(session.events, [
    ['ask', 'Your email for git commits: '],
    ['ask', 'Run it now? git config --global user.email "ana@example.com" [y/N] '],
    ['run', 'git config --global user.email ana@example.com'],
  ]);
  assert.deepEqual(session.runs[0], {
    file: 'git',
    args: ['config', '--global', 'user.email', 'ana@example.com'],
    options: { cwd: CWD },
  });
});

test('one miss outside the table means no offer', async () => {
  const session = sessionOf();
  const misses = [missOf('gh-missing'), missOf('claude-signed-out')];
  assert.equal(canOffer(misses), false);
  assert.equal(canOffer([]), false);
  assert.equal(
    await offerFixes({
      misses,
      ask: session.ask,
      runInTerminal: session.runInTerminal,
      print: session.print,
      cwd: CWD,
    }),
    false,
  );
  assert.deepEqual(session.events, []);
  assert.deepEqual(session.printed, []);
});

test('a plugin that is turned off is never offered', async () => {
  assert.equal(canOffer([missOf('superpowers-off')]), false);
  assert.equal(canOffer([missOf('gh-signed-out'), missOf('superpowers-off')]), false);
  const session = sessionOf();
  assert.equal(await offer(session, ['superpowers-off']), false);
  assert.deepEqual(session.events, []);
});
