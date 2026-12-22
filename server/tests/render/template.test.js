import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderTemplate } from '../../src/render/template.js';

test('fills every placeholder', () => {
  assert.equal(renderTemplate('Hi {{userName}}', { userName: 'Ana' }, 'brief.md'), 'Hi Ana');
  assert.equal(
    renderTemplate('{{a}} and {{b}}, {{a}} again', { a: 'x', b: 'y' }, 'brief.md'),
    'x and y, x again',
  );
});

test('an unknown placeholder throws naming the template', () => {
  assert.throws(() => renderTemplate('{{nope}}', {}, 'sessions.md'), {
    message: 'sessions.md: unknown placeholder {{nope}}',
  });
  assert.throws(() => renderTemplate('{{constructor}}', {}, 'sessions.md'), {
    message: 'sessions.md: unknown placeholder {{constructor}}',
  });
});

test('text without placeholders is unchanged', () => {
  const text = 'No placeholders here, just {single} braces and $& signs.';
  assert.equal(renderTemplate(text, {}, 'plain.md'), text);
});

test('a value holding braces is not rendered again', () => {
  assert.equal(renderTemplate('{{a}}', { a: '{{b}}' }, 'nested.md'), '{{b}}');
});

test('a value holding a dollar sign goes in as it is', () => {
  assert.equal(renderTemplate('{{a}}', { a: '$& and $1' }, 'dollar.md'), '$& and $1');
});
