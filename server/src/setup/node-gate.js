const MIN_NODE_MAJOR = 24;

export function nodeProblemOf(version) {
  const major = Number(String(version).split('.')[0]);
  if (major >= MIN_NODE_MAJOR) {
    return null;
  }
  return `Node.js ${MIN_NODE_MAJOR} or later is needed (found ${version}). Install it from https://nodejs.org (Windows: winget install OpenJS.NodeJS.LTS; macOS: brew install node), then run npm run setup again.`;
}
