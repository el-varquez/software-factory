export const MIN_CLAUDE = '2.1.337';

const REQUIRED_PLUGINS = ['superpowers', 'mattpocock-skills'];
const CLAUDE_VERSION = /\d+\.\d+\.\d+/;
const DOTTED_NUMBERS = /\d+(?:\.\d+)*/;
const INSTALL_LINES = {
  claude: {
    windows: 'Windows: irm https://claude.ai/install.ps1 | iex (PowerShell).',
    macos: 'macOS: curl -fsSL https://claude.ai/install.sh | bash.',
  },
  git: {
    windows: 'Windows: winget install Git.Git.',
    macos: 'macOS: xcode-select --install.',
  },
  gh: {
    windows: 'Windows: winget install GitHub.cli.',
    macos: 'macOS: brew install gh.',
  },
};

const MESSAGE_OF = {
  'claude-missing': (platform) =>
    `Claude Code is not installed. ${installLineOf(platform, INSTALL_LINES.claude)} Then run npm run setup again.`,
  'claude-old': (platform, found) =>
    `Claude Code ${found} is older than ${MIN_CLAUDE}. Run claude update, then npm run setup again.`,
  'claude-signed-out': () =>
    'Claude Code is not signed in. Run claude auth login, then npm run setup again.',
  git: (platform) =>
    `git is not installed. ${installLineOf(platform, INSTALL_LINES.git)} Then run npm run setup again.`,
  'gh-missing': (platform) =>
    `The GitHub CLI (gh) is not installed. ${installLineOf(platform, INSTALL_LINES.gh)} Then run gh auth login and npm run setup again.`,
  'gh-signed-out': () => 'The GitHub CLI is not signed in. Run gh auth login, then npm run setup again.',
  superpowers: () => pluginNotInstalledOf('superpowers'),
  'mattpocock-skills': () => pluginNotInstalledOf('mattpocock-skills'),
  'superpowers-off': (platform, id) => pluginOffOf('superpowers', id),
  'mattpocock-skills-off': (platform, id) => pluginOffOf('mattpocock-skills', id),
  'git-name': () =>
    'git has no name for your commits. Run git config --global user.name "Your Name", then npm run setup again.',
  'git-email': () =>
    'git has no email for your commits. Run git config --global user.email "you@example.com", then npm run setup again.',
  'plugin-list': () =>
    'Could not read the installed plugins (claude plugin list --json gave no list). Update Claude Code with claude update, then run npm run setup again.',
};

export function versionAtLeast(found, min) {
  const foundParts = partsOf(found);
  const minParts = partsOf(min);
  for (let index = 0; index < minParts.length; index += 1) {
    const difference = (foundParts[index] ?? 0) - minParts[index];
    if (difference !== 0) {
      return difference > 0;
    }
  }
  return true;
}

export function checksFolderOf({ projects, home, isFolder }) {
  return projects && isFolder(projects) ? projects : home;
}

export async function mustHaveMissesOf({ run, platform, cwd }) {
  const ask = (file, args) => run(file, args, { cwd });
  const claude = await claudeChecksOf(ask, platform);
  const git = await gitChecksOf(ask, platform);
  const gh = await ghChecksOf(ask, platform);
  const plugins = claude.installed ? await pluginChecksOf(ask, platform) : [];
  return [...claude.misses, ...git.misses, ...gh, ...plugins, ...git.identityMisses];
}

function partsOf(text) {
  const match = DOTTED_NUMBERS.exec(text);
  return match === null ? [] : match[0].split('.').map(Number);
}

async function claudeChecksOf(ask, platform) {
  const version = await ask('claude', ['--version']);
  if (version.code !== 0) {
    return { installed: false, misses: [miss('claude-missing', platform)] };
  }
  const found = claudeVersionOf(version.stdout);
  const auth = await ask('claude', ['auth', 'status']);
  return {
    installed: true,
    misses: [
      ...missIf(!found.current, 'claude-old', platform, found.text),
      ...missIf(auth.code !== 0, 'claude-signed-out', platform),
    ],
  };
}

function claudeVersionOf(stdout) {
  const match = CLAUDE_VERSION.exec(stdout);
  if (match === null) {
    return { text: stdout.trim(), current: false };
  }
  return { text: match[0], current: versionAtLeast(match[0], MIN_CLAUDE) };
}

async function gitChecksOf(ask, platform) {
  const version = await ask('git', ['--version']);
  if (version.code !== 0) {
    return { misses: [miss('git', platform)], identityMisses: [] };
  }
  const name = await ask('git', ['config', '--get', 'user.name']);
  const email = await ask('git', ['config', '--get', 'user.email']);
  return {
    misses: [],
    identityMisses: [
      ...missIf(!hasValue(name), 'git-name', platform),
      ...missIf(!hasValue(email), 'git-email', platform),
    ],
  };
}

function hasValue(answer) {
  return answer.code === 0 && answer.stdout.trim() !== '';
}

async function ghChecksOf(ask, platform) {
  const version = await ask('gh', ['--version']);
  if (version.code !== 0) {
    return [miss('gh-missing', platform)];
  }
  const auth = await ask('gh', ['auth', 'status']);
  return missIf(auth.code !== 0, 'gh-signed-out', platform);
}

async function pluginChecksOf(ask, platform) {
  const answer = await ask('claude', ['plugin', 'list', '--json']);
  const plugins = pluginsOf(answer);
  if (plugins === null) {
    return [miss('plugin-list', platform)];
  }
  return REQUIRED_PLUGINS.flatMap((name) => pluginMissesOf(name, plugins, platform));
}

function pluginsOf(answer) {
  if (answer.code !== 0) {
    return null;
  }
  try {
    const parsed = JSON.parse(answer.stdout);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function pluginMissesOf(name, plugins, platform) {
  const entries = plugins.filter(
    (plugin) => typeof plugin?.id === 'string' && plugin.id.startsWith(`${name}@`),
  );
  if (entries.some((plugin) => plugin.enabled === true)) {
    return [];
  }
  if (entries.length === 0) {
    return [miss(name, platform)];
  }
  return [miss(`${name}-off`, platform, entries[0].id)];
}

function missIf(failed, key, platform, detail) {
  return failed ? [miss(key, platform, detail)] : [];
}

function miss(key, platform, detail) {
  return { key, message: MESSAGE_OF[key](platform, detail) };
}

function installLineOf(platform, lines) {
  return platform === 'win32' ? lines.windows : lines.macos;
}

function pluginNotInstalledOf(name) {
  return `The ${name} plugin is not installed. Run claude plugin install ${name} --marketplace anthropics/claude-plugins-official, then npm run setup again.`;
}

function pluginOffOf(name, id) {
  return `The ${name} plugin is installed but turned off. Run claude plugin enable ${id}, then npm run setup again.`;
}
