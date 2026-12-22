const BYTE_ORDER_MARK = '\uFEFF';

export function settingsAfter(existing, factoryDir, path) {
  if (existing === null) {
    return { text: textOf({ env: { FACTORY_DIR: factoryDir } }) };
  }
  const settings = parsedOf(existing);
  if (!isObject(settings)) {
    return { error: `${path} is not a JSON object. Fix it or move it away, then run setup again.` };
  }
  if (Object.hasOwn(settings, 'env') && !isObject(settings.env)) {
    return {
      error: `${path}: env is not a JSON object. Fix it or move it away, then run setup again.`,
    };
  }
  if (settings.env?.FACTORY_DIR === factoryDir) {
    return { text: null };
  }
  settings.env = { ...settings.env, FACTORY_DIR: factoryDir };
  return { text: textOf(settings) };
}

function parsedOf(text) {
  try {
    return JSON.parse(withoutByteOrderMark(text));
  } catch {
    return undefined;
  }
}

function withoutByteOrderMark(text) {
  return text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text;
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(settings) {
  return `${JSON.stringify(settings, null, 2)}\n`;
}
