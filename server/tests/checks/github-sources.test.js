import { test } from 'node:test';
import assert from 'node:assert/strict';
import { githubTexts } from '../../src/checks/github-sources.js';

const REPO = 'ana-dev/software-factory';

const REPLIES = {
  [`repos/${REPO}/pulls?state=all&per_page=100`]: [
    { number: 3, title: 'Add quokka', body: 'Body text', head: { ref: 'feat/quokka' } },
  ],
  [`repos/${REPO}/issues/comments?per_page=100`]: [{ id: 11, body: 'Issue note' }],
  [`repos/${REPO}/pulls/comments?per_page=100`]: [{ id: 12, body: 'Review note' }],
  [`repos/${REPO}/pulls/3/reviews?per_page=100`]: [{ id: 13, body: 'Looks fine' }],
};

async function fakeGh(args) {
  assert.ok(args.includes('--paginate'));
  return JSON.stringify(REPLIES[args.at(-1)]);
}

test('PR titles, bodies, branches, comments and reviews become texts', async () => {
  assert.deepEqual(await githubTexts(fakeGh, REPO), [
    { source: 'PR #3 title', text: 'Add quokka' },
    { source: 'PR #3 body', text: 'Body text' },
    { source: 'PR #3 branch', text: 'feat/quokka' },
    { source: 'issue comment 11', text: 'Issue note' },
    { source: 'review comment 12', text: 'Review note' },
    { source: 'PR #3 review 13', text: 'Looks fine' },
  ]);
});
