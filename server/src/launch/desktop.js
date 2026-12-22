import { sessionsOf } from './sessions.js';

export function desktopOpenOf(config) {
  return { cwd: config.projectsFolder, argv: ['claude', '--desktop'] };
}

export function desktopStepsOf(config, platform) {
  const folder = config.projectsFolder;
  const sessions = sessionsOf(config);
  return [
    `1. Claude Code Desktop opens on ${folder}. If it does not, open it and pick that folder.`,
    `2. For each further session press ${newSessionKeyOf(platform)} and pick ${folder}.`,
    `3. Rename each session by clicking its title, exactly: ${sessions.map((session) => session.name).join(', ')}`,
    '4. Pick each session\'s model and effort in the model picker:',
    ...sessions.map(modelLineOf),
    '5. Accept the folder trust prompt once.',
    '6. In the Orchestrator type /factory',
    `7. For the Board page run this in the software-factory folder: npm run page -- --projects "${folder}" --open`,
  ];
}

function newSessionKeyOf(platform) {
  return platform === 'darwin' ? 'Cmd+N' : 'Ctrl+N';
}

function modelLineOf(session) {
  return `   ${session.name}: ${session.model}, ${session.effort}`;
}
