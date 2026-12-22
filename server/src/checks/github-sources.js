export async function githubTexts(gh, repo) {
  const pulls = await listAll(gh, `repos/${repo}/pulls?state=all&per_page=100`);
  const issueComments = await listAll(gh, `repos/${repo}/issues/comments?per_page=100`);
  const reviewComments = await listAll(gh, `repos/${repo}/pulls/comments?per_page=100`);
  return [
    ...pulls.flatMap(pullTexts),
    ...issueComments.flatMap((comment) => textOf(`issue comment ${comment.id}`, comment.body)),
    ...reviewComments.flatMap((comment) => textOf(`review comment ${comment.id}`, comment.body)),
    ...(await reviewTexts(gh, repo, pulls)),
  ];
}

async function listAll(gh, endpoint) {
  return JSON.parse(await gh(['api', '--paginate', endpoint]));
}

async function reviewTexts(gh, repo, pulls) {
  const texts = [];
  for (const pull of pulls) {
    const reviews = await listAll(gh, `repos/${repo}/pulls/${pull.number}/reviews?per_page=100`);
    texts.push(...reviews.flatMap((review) => textOf(`PR #${pull.number} review ${review.id}`, review.body)));
  }
  return texts;
}

function pullTexts(pull) {
  const label = `PR #${pull.number}`;
  return [
    ...textOf(`${label} title`, pull.title),
    ...textOf(`${label} body`, pull.body),
    ...textOf(`${label} branch`, pull.head?.ref),
  ];
}

function textOf(source, value) {
  return typeof value === 'string' && value !== '' ? [{ source, text: value }] : [];
}
