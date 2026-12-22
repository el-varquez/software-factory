import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC_WORDS } from '../../src/checks/privacy-rules.js';
import { formatHit, identityHits, isBinary, scanText, withoutPrivateTerms } from '../../src/checks/scan.js';

const LOGIN = 'ana-dev';
const ADDRESS = `ana.dev@${'mail'}.test`;
const PERSONAL = `ana@${'mail'}.test`;
const NOREPLY_ANA = '1+ana-dev@users.noreply.github.com';

function scan(body, options = {}) {
  return scanText({ source: 'notes', text: body }, { privateTerms: [], login: LOGIN, ...options });
}

function identity(name, email, source = 'commit abcdef1 author') {
  return { source, name, email };
}

function mixedCase(word) {
  return [...word].map((letter, position) => (position % 2 === 0 ? letter.toUpperCase() : letter)).join('');
}

function rulesOf(hits) {
  return hits.map(({ rule }) => rule);
}

test('a private term is P1 with its index and never printed', () => {
  const hits = scanText(
    { source: 'notes', text: 'line one\nwe met Zebra-Corp' },
    { privateTerms: ['quokka', 'zebra-corp'], login: LOGIN },
  );
  assert.deepEqual(hits, [{ source: 'notes', line: 2, rule: 'P1', term: 2 }]);
  const printed = formatHit(hits[0]);
  assert.match(printed, /#2/);
  assert.doesNotMatch(printed, /zebra/i);
});

test('the repo URL is allowed and the bare login is P5', () => {
  assert.deepEqual(scan('https://github.com/ana-dev/software-factory.git'), []);
  assert.deepEqual(scan('ana-dev/software-factory'), []);
  assert.deepEqual(scan('made by ana-dev'), [{ source: 'notes', line: 1, rule: 'P5' }]);
});

test('allowed spans are cut before P1', () => {
  assert.deepEqual(scan('github.com/ana-dev/software-factory', { privateTerms: ['ana-dev'] }), []);
  assert.deepEqual(scan('ana-dev', { privateTerms: ['ana-dev'] }), [
    { source: 'notes', line: 1, rule: 'P1', term: 1 },
    { source: 'notes', line: 1, rule: 'P5' },
  ]);
});

test('a merge message is allowed', () => {
  assert.deepEqual(scan('Merge pull request #12 from ana-dev/feat/foundation'), []);
});

test('a private term in a merged branch name is still P1', () => {
  assert.deepEqual(scan('Merge pull request #12 from ana-dev/feat/quokka', { privateTerms: ['quokka'] }), [
    { source: 'notes', line: 1, rule: 'P1', term: 1 },
  ]);
});

test('home paths are P2 and the runner home is not', () => {
  const homes = [
    ['C:', 'Users', 'Ana', 'x'].join('\\'),
    ['C:', 'Users', 'Ana', 'x'].join('/'),
    ['', 'Users', 'ana', 'x'].join('/'),
    ['', 'home', 'ana', 'x'].join('/'),
  ];
  for (const home of homes) {
    assert.deepEqual(rulesOf(scan(home)), ['P2'], home);
  }
  assert.deepEqual(scan('/home/runner/work/x'), []);
  assert.deepEqual(rulesOf(scan(['', 'home', 'runner2', 'work', 'x'].join('/'))), ['P2']);
});

test(`${'One' + 'Drive'} is P3`, () => {
  assert.deepEqual(rulesOf(scan(['One' + 'Drive', 'Documents'].join('\\'))), ['P3']);
});

test('emails are P4 unless no-reply or example', () => {
  assert.deepEqual(rulesOf(scan(`ana@${'mail'}.test`)), ['P4']);
  for (const email of ['x@example.com', 'y@example.org', 'noreply@github.com', 'noreply@anthropic.com', NOREPLY_ANA]) {
    assert.deepEqual(scan(email), [], email);
  }
});

test('spec-5 words and versioned model names are P6', () => {
  for (const word of PUBLIC_WORDS) {
    assert.deepEqual(rulesOf(scan(mixedCase(word))), ['P6'], word);
  }
  for (const body of ['Opus 5', 'sonnet-4', 'haiku5']) {
    assert.deepEqual(rulesOf(scan(body)), ['P6'], body);
  }
  for (const body of ['opus', 'sonnet']) {
    assert.deepEqual(scan(body), [], body);
  }
});

test('the rules file is exempt from P6 only', () => {
  const path = 'server/src/checks/privacy-rules.js';
  const item = { source: `path:${path}`, text: `clickup\n${['C:', 'Users', 'Ana'].join('/')}`, path };
  assert.deepEqual(scanText(item, { privateTerms: [], login: LOGIN }), [
    { source: item.source, line: 2, rule: 'P2' },
  ]);
});

test('identities: no-reply passes, a personal email fails P7', () => {
  const options = { privateTerms: ['quokka'], login: LOGIN, allowedEmails: [] };
  assert.deepEqual(
    identityHits([identity('ana-dev', NOREPLY_ANA), identity('GitHub', 'noreply@github.com')], options),
    [],
  );
  assert.deepEqual(identityHits([identity('Ana', PERSONAL)], options), [
    { source: 'commit abcdef1 author', line: 0, rule: 'P7' },
  ]);
  assert.deepEqual(identityHits([identity('Quokka Q', '1+x@users.noreply.github.com')], options), [
    { source: 'commit abcdef1 author', line: 0, rule: 'P7' },
  ]);
});

test('an allow-listed identity email passes P7', () => {
  const options = { privateTerms: ['ana.dev'], login: LOGIN, allowedEmails: [ADDRESS.toUpperCase()] };
  assert.deepEqual(identityHits([identity(LOGIN, ADDRESS)], options), []);
});

test('the same email in a file is still P4', () => {
  assert.deepEqual(rulesOf(scan(ADDRESS, { privateTerms: ['ana.dev'] })), ['P1', 'P4']);
});

test('a missing allow-list leaves only the no-reply forms', () => {
  const options = { privateTerms: ['ana.dev'], login: LOGIN, allowedEmails: [] };
  assert.deepEqual(rulesOf(identityHits([identity(LOGIN, ADDRESS)], options)), ['P7']);
  assert.deepEqual(
    identityHits([identity(LOGIN, NOREPLY_ANA), identity('GitHub', 'noreply@github.com')], options),
    [],
  );
});

test('an allow-listed email is never printed', () => {
  const options = { privateTerms: [], login: LOGIN, allowedEmails: [`other@${'mail'}.test`] };
  const hits = identityHits([identity('Ana', PERSONAL)], options);
  assert.equal(hits.length, 1);
  assert.equal(formatHit(hits[0]), 'commit abcdef1 author: P7');
});

test('binary bytes are detected', () => {
  const binary = new Uint8Array(100).fill(65);
  binary[10] = 0;
  assert.equal(isBinary(binary), true);
  assert.equal(isBinary(new TextEncoder().encode('plain text')), false);
});

test('a longer private term is masked before a shorter one inside it', () => {
  assert.equal(withoutPrivateTerms('Quokka-Farm and quokka', ['quokka', 'quokka-farm']), '[#2] and [#1]');
});
