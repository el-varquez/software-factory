import { FACTORY_IMPORT_LINE } from '../render/factory-files.js';

const BYTE_ORDER_MARK = '\uFEFF';

export function claudeMdAfter(existing) {
  if (existing === null) {
    return `${FACTORY_IMPORT_LINE}\n`;
  }
  if (importsFactory(existing)) {
    return null;
  }
  const lineEnding = lineEndingOf(existing);
  if (withoutByteOrderMark(existing) === '') {
    return `${existing}${FACTORY_IMPORT_LINE}${lineEnding}`;
  }
  const complete = existing.endsWith('\n') ? existing : `${existing}${lineEnding}`;
  return `${complete}${lineEnding}${FACTORY_IMPORT_LINE}${lineEnding}`;
}

function importsFactory(text) {
  return withoutByteOrderMark(text).split(/\r?\n/).includes(FACTORY_IMPORT_LINE);
}

function lineEndingOf(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function withoutByteOrderMark(text) {
  return text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text;
}
