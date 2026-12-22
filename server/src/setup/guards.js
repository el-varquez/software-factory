import { realpathSync } from 'node:fs';
import path from 'node:path';
import { windowsPathProblemOf } from '../launch/windows-terminal.js';

const CASE_BLIND_PLATFORMS = ['win32', 'darwin'];

export function configDirOf(env, home) {
  return env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
}

export function projectsFolderProblemOf(folder, { home, configDir, cloneDir, platform, exists }) {
  if (!exists(folder)) {
    return `The projects folder ${folder} does not exist. Create it or pick another, then run setup again.`;
  }
  const place = placeOf(platform);
  if (place.isRoot(folder)) {
    return 'Pick a projects folder, not the root of a drive.';
  }
  if (place.isSame(folder, home)) {
    return 'Pick a projects folder, not your home folder.';
  }
  if (place.isWithin(folder, configDir)) {
    return `${folder} is Claude Code's own config folder or inside it. Pick another projects folder.`;
  }
  const ownClaudeFolder = place.childOf(folder, '.claude');
  if (place.isSame(ownClaudeFolder, configDir)) {
    return `${ownClaudeFolder} is Claude Code's own config folder. Pick another projects folder.`;
  }
  if (place.isWithin(folder, cloneDir)) {
    return `${folder} is this repository or inside it. Pick another projects folder.`;
  }
  return platform === 'win32' ? windowsPathProblemOf(folder) : null;
}

function placeOf(platform) {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const caseBlind = CASE_BLIND_PLATFORMS.includes(platform);
  const keyOf = (value) => {
    const real = pathApi.resolve(realPathOf(value));
    return caseBlind ? real.toLowerCase() : real;
  };
  return {
    isRoot: (value) =>
      [pathApi.resolve(value), keyOf(value)].some(
        (candidate) => pathApi.dirname(candidate) === candidate,
      ),
    isSame: (left, right) => keyOf(left) === keyOf(right),
    isWithin: (child, parent) => isWithinPath(keyOf(child), keyOf(parent), pathApi),
    childOf: (parent, name) => pathApi.join(parent, name),
  };
}

function isWithinPath(child, parent, pathApi) {
  const relative = pathApi.relative(parent, child);
  if (relative === '') {
    return true;
  }
  const climbsOut = relative === '..' || relative.startsWith(`..${pathApi.sep}`);
  return !climbsOut && !pathApi.isAbsolute(relative);
}

function realPathOf(value) {
  try {
    return realpathSync.native(value);
  } catch {
    return value;
  }
}
