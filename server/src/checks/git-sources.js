import { isBinary } from './scan.js';

const GITLINK_MODE = '160000';
const COMMIT_TYPE = 'commit';
const BLOB_TYPE_SUFFIX = ' blob';

export async function treeTexts(git) {
  const entries = parseTreeListing(await git(['ls-tree', '-r', '-z', 'HEAD']));
  const read = await readBlobs(
    git,
    entries.filter(isBlobEntry).map(({ sha, path }) => ({ sha, path, source: `${shortSha(sha)}:${path}` })),
  );
  return {
    texts: [...pathTexts(entries.map(({ path }) => path)), ...read.texts],
    files: entries.length,
    binary: read.binary,
  };
}

export async function rangeTexts(git, range) {
  const shas = await revList(git, [range]);
  const meta = await commitMetaTexts(git, shas);
  const paths = new Set();
  const blobTexts = [];
  let binary = 0;
  for (const sha of shas) {
    const changes = await addedChanges(git, sha);
    changes.forEach(({ path }) => paths.add(path));
    const read = await readBlobs(
      git,
      changes.filter(isBlobChange).map(({ sha: blobSha, path }) => ({
        sha: blobSha,
        path,
        source: `${shortSha(sha)}:${path}`,
      })),
    );
    blobTexts.push(...read.texts);
    binary += read.binary;
  }
  return {
    texts: [...meta.texts, ...pathTexts(paths), ...blobTexts],
    identities: meta.identities,
    commits: shas.length,
    binary,
  };
}

export async function historyTexts(git) {
  const shas = await revList(git, ['--all']);
  const meta = await commitMetaTexts(git, shas);
  const paths = new Set();
  for (const sha of shas) {
    (await addedChanges(git, sha)).forEach(({ path }) => paths.add(path));
  }
  const read = await readBlobs(
    git,
    (await reachableBlobs(git)).map(({ sha, path }) => ({ sha, path, source: `${shortSha(sha)}:${path}` })),
  );
  return {
    texts: [...meta.texts, ...pathTexts(paths), ...read.texts],
    identities: meta.identities,
    commits: shas.length,
    binary: read.binary,
  };
}

function parseTreeListing(buffer) {
  return splitNul(buffer).map(parseTreeEntry);
}

function parseTreeEntry(record) {
  const tab = record.indexOf('\t');
  const [, type, sha] = record.slice(0, tab).split(' ');
  return { type, sha, path: record.slice(tab + 1) };
}

function isBlobEntry({ type }) {
  return type !== COMMIT_TYPE;
}

async function revList(git, args) {
  return splitLines(await git(['rev-list', ...args]));
}

async function commitMetaTexts(git, shas) {
  const texts = [];
  const identities = [];
  for (const sha of shas) {
    const meta = await commitMeta(git, sha);
    texts.push(...meta.texts);
    identities.push(...meta.identities);
  }
  return { texts, identities };
}

async function commitMeta(git, sha) {
  const label = shortSha(sha);
  const message = await git(['show', '-s', '--format=%B', sha]);
  const people = splitNulFields(await git(['show', '-s', '--format=%an%x00%ae%x00%cn%x00%ce', sha]));
  const [authorName, authorEmail, committerName, committerEmail] = people;
  return {
    texts: [{ source: `commit ${label} message`, text: message.toString('utf8') }],
    identities: [
      { source: `commit ${label} author`, name: authorName, email: authorEmail },
      { source: `commit ${label} committer`, name: committerName, email: committerEmail },
    ],
  };
}

async function addedChanges(git, sha) {
  const output = await git([
    'diff-tree',
    '-r',
    '-m',
    '--no-commit-id',
    '--root',
    '-z',
    '--diff-filter=d',
    sha,
  ]);
  return uniqueChanges(parseDiffTree(output));
}

function parseDiffTree(buffer) {
  const tokens = splitNul(buffer);
  const changes = [];
  for (let position = 0; position < tokens.length; position += 1) {
    if (tokens[position].startsWith(':') && tokens[position + 1] !== undefined) {
      const [, mode, , sha] = tokens[position].slice(1).split(' ');
      changes.push({ mode, sha, path: tokens[position + 1] });
      position += 1;
    }
  }
  return changes;
}

function uniqueChanges(changes) {
  const seen = new Set();
  return changes.filter(({ sha, path }) => {
    const key = `${sha} ${path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isBlobChange({ mode }) {
  return mode !== GITLINK_MODE;
}

async function reachableBlobs(git) {
  const blobShas = await blobShaSet(git);
  return splitLines(await git(['rev-list', '--all', '--objects']))
    .map(parseObjectLine)
    .filter(({ sha }) => blobShas.has(sha));
}

async function blobShaSet(git) {
  const lines = splitLines(await git(['cat-file', '--batch-all-objects', '--batch-check=%(objectname) %(objecttype)']));
  return new Set(
    lines
      .filter((line) => line.endsWith(BLOB_TYPE_SUFFIX))
      .map((line) => line.slice(0, line.indexOf(' '))),
  );
}

function parseObjectLine(line) {
  const space = line.indexOf(' ');
  return space === -1 ? { sha: line, path: '' } : { sha: line.slice(0, space), path: line.slice(space + 1) };
}

async function readBlobs(git, blobs) {
  const texts = [];
  let binary = 0;
  for (const { sha, path, source } of blobs) {
    const bytes = await git(['cat-file', 'blob', sha]);
    if (isBinary(bytes)) {
      binary += 1;
    } else {
      texts.push({ source, text: bytes.toString('utf8'), path });
    }
  }
  return { texts, binary };
}

function pathTexts(paths) {
  return [...paths].map((path) => ({ source: `path:${path}`, text: path, path }));
}

function shortSha(sha) {
  return sha.slice(0, 7);
}

function splitNul(buffer) {
  return buffer.toString('utf8').split('\0').filter((part) => part !== '');
}

function splitNulFields(buffer) {
  return buffer.toString('utf8').replace(/\n$/, '').split('\0');
}

function splitLines(buffer) {
  return buffer.toString('utf8').split('\n').filter((line) => line !== '');
}
