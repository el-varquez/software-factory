const PLACEHOLDER = /\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g;

export function renderTemplate(text, values, name) {
  return text.replace(PLACEHOLDER, (_match, key) => placeholderValue(values, key, name));
}

function placeholderValue(values, key, name) {
  if (!Object.hasOwn(values, key)) {
    throw new Error(`${name}: unknown placeholder {{${key}}}`);
  }
  return values[key];
}
