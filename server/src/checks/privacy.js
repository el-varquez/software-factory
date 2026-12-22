import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { githubTexts } from './github-sources.js';
import { historyTexts, rangeTexts, treeTexts } from './git-sources.js';
import { formatHit, identityHits, scanText, withoutPrivateTerms } from './scan.js';

const OPTIONS = {
  tree: { type: 'boolean' },
  range: { type: 'string' },
  history: { type: 'boolean' },
  github: { type: 'string' },
  'pr-text': { type: 'boolean' },
  owner: { type: 'string' },
  'public-only': { type: 'boolean' },
};
const MAX_BUFFER = Infinity;
const REMOTE_OWNER = /github\.com[:\/]([^\/\s]+)\//;
const MISSING_LIST = 'the private term list is missing (PRIVATE_TERMS or PRIVATE_TERMS_FILE)';
const MISSING_PR_TEXT = 'PR_TITLE and PR_BODY are both missing';
const GENERIC_FAILURE = 'the check could not complete';

class CheckError extends Error {}

async function main(argv, env) {
  const output = createOutput();
  try {
    process.exitCode = await runCheck(argv, env, output);
  } catch (error) {
    output.error(`privacy: ${messageOf(error)}`);
    process.exitCode = 2;
  }
}

function createOutput() {
  let terms = [];
  return {
    useTerms(privateTerms) {
      terms = privateTerms;
    },
    line(text) {
      console.log(withoutPrivateTerms(text, terms));
    },
    error(text) {
      console.error(withoutPrivateTerms(text, terms));
    },
  };
}

function messageOf(error) {
  return error instanceof CheckError ? error.message : GENERIC_FAILURE;
}

async function runCheck(argv, env, output) {
  const values = parseFlags(argv);
  const sources = sourcesOf(values);
  const privateTerms = privateTermsOf(env);
  output.useTerms(privateTerms);
  if (privateTerms.length === 0 && values['public-only'] !== true) {
    throw new CheckError(MISSING_LIST);
  }
  const allowedEmails = allowedEmailsOf(env);
  const prTexts = sources.prText ? prTextsOf(env) : [];
  await requireRepository(runGit);
  const login = values.owner ?? (await originOwner(runGit));
  const gathered = await gather(sources, { git: runGit, gh: runGh, prTexts });
  const hits = findHits(gathered, { privateTerms, login, allowedEmails });
  return report(gathered, hits, output);
}

function parseFlags(argv) {
  try {
    return parseArgs({ args: argv, options: OPTIONS, strict: true, allowPositionals: false }).values;
  } catch {
    throw new CheckError('invalid arguments');
  }
}

function sourcesOf(values) {
  const sources = {
    tree: values.tree === true,
    history: values.history === true,
    prText: values['pr-text'] === true,
    range: values.range,
    github: values.github,
  };
  const anySource =
    sources.tree || sources.history || sources.prText || sources.range !== undefined || sources.github !== undefined;
  return anySource ? sources : { ...sources, tree: true };
}

function privateTermsOf(env) {
  try {
    return listFrom(env.PRIVATE_TERMS, env.PRIVATE_TERMS_FILE);
  } catch {
    return [];
  }
}

function allowedEmailsOf(env) {
  try {
    return listFrom(env.IDENTITY_EMAILS, env.IDENTITY_EMAILS_FILE);
  } catch {
    throw new CheckError('the identity allow-list cannot be read');
  }
}

function listFrom(inline, filePath) {
  const fromVariable = parseList(inline ?? '');
  if (fromVariable.length > 0) return fromVariable;
  if (filePath === undefined || filePath === '') return [];
  return parseList(readFileSync(filePath, 'utf8'));
}

function parseList(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

function prTextsOf(env) {
  const title = presentValue(env.PR_TITLE);
  const body = presentValue(env.PR_BODY);
  if (title === undefined && body === undefined) {
    throw new CheckError(MISSING_PR_TEXT);
  }
  return [
    ...(title === undefined ? [] : [{ source: 'PR title', text: title }]),
    ...(body === undefined ? [] : [{ source: 'PR body', text: body }]),
  ];
}

function presentValue(value) {
  return value === undefined || value === '' ? undefined : value;
}

async function requireRepository(git) {
  try {
    await git(['rev-parse', '--git-dir']);
  } catch {
    throw new CheckError('not a git repository');
  }
}

async function originOwner(git) {
  try {
    const url = (await git(['remote', 'get-url', 'origin'])).toString('utf8');
    const match = REMOTE_OWNER.exec(url);
    return match === null ? null : match[1];
  } catch {
    return null;
  }
}

async function gather(sources, context) {
  const gathered = { files: 0, commits: 0, binary: 0, texts: [...context.prTexts], identities: [] };
  if (sources.tree) absorb(gathered, await treeTexts(context.git));
  if (sources.range !== undefined) absorb(gathered, await rangeTexts(context.git, sources.range));
  if (sources.history) absorb(gathered, await historyTexts(context.git));
  if (sources.github !== undefined) absorb(gathered, { texts: await githubTexts(context.gh, sources.github) });
  return gathered;
}

function absorb(gathered, part) {
  gathered.files += part.files ?? 0;
  gathered.commits += part.commits ?? 0;
  gathered.binary += part.binary ?? 0;
  gathered.texts.push(...(part.texts ?? []));
  gathered.identities.push(...(part.identities ?? []));
}

function findHits(gathered, options) {
  return [
    ...gathered.texts.flatMap((text) => scanText(text, options)),
    ...identityHits(gathered.identities, options),
  ];
}

function report(gathered, hits, output) {
  if (hits.length === 0) {
    output.line(okLine(gathered));
    return 0;
  }
  output.line('privacy: FAILED');
  hits.forEach((hit) => output.line(formatHit(hit)));
  return 1;
}

function okLine({ files, commits, texts, binary }) {
  return `privacy: OK — ${files} files, ${commits} commits, ${texts.length} texts checked (${binary} binary skipped)`;
}

function runGit(args) {
  return runTool('git', args, 'buffer');
}

function runGh(args) {
  return runTool('gh', args, 'utf8');
}

function runTool(tool, args, encoding) {
  return new Promise((resolve, reject) => {
    execFile(tool, args, { encoding, maxBuffer: MAX_BUFFER, windowsHide: true }, (error, stdout) => {
      if (error) {
        reject(new CheckError(`${tool} failed`));
      } else {
        resolve(stdout);
      }
    });
  });
}

function isRunAsScript() {
  return process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isRunAsScript()) {
  main(process.argv.slice(2), process.env);
}
