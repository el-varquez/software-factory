import {
  ALLOWED_EMAIL_ENDINGS,
  CLOUD_DRIVE_WORD,
  EMAIL_ADDRESS,
  HOME_PATHS,
  NOREPLY_IDENTITY,
  P6_EXEMPT,
  PUBLIC_WORDS,
  VERSIONED_MODEL,
} from './privacy-rules.js';

const LINE_BREAK = /\r?\n/;
const BINARY_PROBE_LENGTH = 8000;
const PUBLIC_WORD_PATTERN = new RegExp(
  [...PUBLIC_WORDS.map(escapeRegExp), VERSIONED_MODEL.source].join('|'),
  'i',
);

export function scanText(item, { privateTerms, login }) {
  const lines = item.text.split(LINE_BREAK);
  const cutLines = withoutAllowedSpans(item.text, login).split(LINE_BREAK);
  return [
    ...termHits(item, cutLines, privateTerms),
    ...lineHits(item, lines, 'P2', hasHomePath),
    ...lineHits(item, lines, 'P3', (line) => CLOUD_DRIVE_WORD.test(line)),
    ...lineHits(item, lines, 'P4', hasDisallowedEmail),
    ...loginHits(item, cutLines, login),
    ...(isP6Exempt(item.path) ? [] : lineHits(item, lines, 'P6', (line) => PUBLIC_WORD_PATTERN.test(line))),
  ];
}

export function withoutAllowedSpans(text, login) {
  if (login === null) return text;
  return allowedSpanPatterns(login).reduce((cut, pattern) => cut.replace(pattern, blankOf), text);
}

export function identityHits(identities, options) {
  return identities
    .filter((identity) => !identityPasses(identity, options))
    .map(({ source }) => ({ source, line: 0, rule: 'P7' }));
}

export function isBinary(bytes) {
  return bytes.subarray(0, BINARY_PROBE_LENGTH).includes(0);
}

export function formatHit(hit) {
  if (hit.line === 0) return `${hit.source}: ${hit.rule}`;
  const termPart = hit.rule === 'P1' ? ` #${hit.term}` : '';
  return `${hit.source}:${hit.line}: ${hit.rule}${termPart}`;
}

export function withoutPrivateTerms(line, privateTerms) {
  const entries = termEntries(privateTerms).sort((a, b) => b.term.length - a.term.length);
  if (entries.length === 0) return line;
  const pattern = new RegExp(entries.map(({ term }) => escapeRegExp(term)).join('|'), 'gi');
  return line.replace(pattern, (match) => `[#${numberOfTerm(entries, match)}]`);
}

function termHits(item, lines, privateTerms) {
  const entries = termEntries(privateTerms);
  return lines.flatMap((line, index) =>
    entries
      .filter(({ term }) => containsIgnoringCase(line, term))
      .map(({ number }) => ({ source: item.source, line: index + 1, rule: 'P1', term: number })),
  );
}

function loginHits(item, cutLines, login) {
  if (login === null) return [];
  const pattern = new RegExp(escapeRegExp(login), 'i');
  return lineHits(item, cutLines, 'P5', (line) => pattern.test(line));
}

function lineHits(item, lines, rule, matches) {
  return lines.flatMap((line, index) => (matches(line) ? [{ source: item.source, line: index + 1, rule }] : []));
}

function hasHomePath(line) {
  return HOME_PATHS.some((pattern) => pattern.test(line));
}

function hasDisallowedEmail(line) {
  return [...line.matchAll(EMAIL_ADDRESS)].some(([address]) => !isAllowedEmail(address));
}

function isAllowedEmail(address) {
  const lower = address.toLowerCase();
  return ALLOWED_EMAIL_ENDINGS.some((ending) => lower.endsWith(ending));
}

function isP6Exempt(path) {
  return path !== undefined && P6_EXEMPT.some((entry) => (entry.endsWith('/') ? path.startsWith(entry) : path === entry));
}

function allowedSpanPatterns(login) {
  const owner = escapeRegExp(login);
  return [
    new RegExp(`github\\.com/${owner}/software-factory(\\.git)?`, 'gi'),
    new RegExp(`${owner}/software-factory`, 'gi'),
    new RegExp(`Merge pull request #\\d+ from ${owner}/`, 'gi'),
    new RegExp(`\\d+\\+${owner}@users\\.noreply\\.github\\.com`, 'gi'),
  ];
}

function blankOf(span) {
  return ' '.repeat(span.length);
}

function identityPasses(identity, { privateTerms, login, allowedEmails }) {
  return emailPasses(identity.email, allowedEmails) && namePasses(identity.name, privateTerms, login);
}

function emailPasses(email, allowedEmails) {
  const lower = email.toLowerCase();
  return (
    NOREPLY_IDENTITY.test(email) ||
    lower === 'noreply@github.com' ||
    allowedEmails.some((allowed) => allowed.toLowerCase() === lower)
  );
}

function namePasses(name, privateTerms, login) {
  return isOwnName(name, login) || name === 'GitHub' || !containsAnyTerm(name, privateTerms);
}

function isOwnName(name, login) {
  return login !== null && name.toLowerCase() === login.toLowerCase();
}

function containsAnyTerm(text, privateTerms) {
  return termEntries(privateTerms).some(({ term }) => containsIgnoringCase(text, term));
}

function termEntries(privateTerms) {
  return privateTerms
    .map((term, position) => ({ term, number: position + 1 }))
    .filter(({ term }) => term.trim() !== '');
}

function numberOfTerm(entries, match) {
  return entries.find(({ term }) => new RegExp(`^${escapeRegExp(term)}$`, 'i').test(match)).number;
}

function containsIgnoringCase(line, term) {
  return line.toLowerCase().includes(term.toLowerCase());
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
