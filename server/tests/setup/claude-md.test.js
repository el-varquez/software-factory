import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claudeMdAfter } from '../../src/setup/claude-md.js';

test('no CLAUDE.md gets one with the import line', () => {
  assert.equal(claudeMdAfter(null), '@.claude/factory/factory.md\n');
});

test('an existing CLAUDE.md keeps its text and gains one import line', () => {
  assert.equal(claudeMdAfter('# Mine\nrule'), '# Mine\nrule\n\n@.claude/factory/factory.md\n');
});

test('a CLAUDE.md that already imports is unchanged', () => {
  assert.equal(claudeMdAfter('# Mine\n@.claude/factory/factory.md\n'), null);
});

test('a CLAUDE.md with Windows line endings that already imports is unchanged', () => {
  assert.equal(claudeMdAfter('# Mine\r\n@.claude/factory/factory.md\r\n'), null);
});

test('a CLAUDE.md with Windows line endings gains the line in its own ending', () => {
  assert.equal(
    claudeMdAfter('# Mine\r\nrule\r\n'),
    '# Mine\r\nrule\r\n\r\n@.claude/factory/factory.md\r\n',
  );
});

test('an import line right after a byte order mark counts', () => {
  assert.equal(claudeMdAfter('\uFEFF@.claude/factory/factory.md\n'), null);
});

test('a byte order mark stays in place', () => {
  assert.equal(
    claudeMdAfter('\uFEFF# Mine\nrule'),
    '\uFEFF# Mine\nrule\n\n@.claude/factory/factory.md\n',
  );
});

test('an empty CLAUDE.md gets just the import line', () => {
  assert.equal(claudeMdAfter(''), '@.claude/factory/factory.md\n');
});

test('a CLAUDE.md with only a byte order mark gets the import line after it', () => {
  assert.equal(claudeMdAfter('\uFEFF'), '\uFEFF@.claude/factory/factory.md\n');
});
