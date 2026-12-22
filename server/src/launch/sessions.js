import { laneNamesOf, sessionSettingsOf } from '../config/lanes.js';

export const TMUX_SESSION = 'software-factory';

const BOARD_ENTRY = 'server/src/board/main.js';

export function sessionsOf(config) {
  return laneNamesOf(config).map((name) => ({ name, ...sessionSettingsOf(config, name) }));
}

export function claudeArgvOf(session) {
  return ['claude', '--name', session.name, '--model', session.model, '--effort', session.effort];
}

export function boardCommandOf(config, cloneDir) {
  return {
    cwd: cloneDir,
    argv: ['node', BOARD_ENTRY, '--projects', config.projectsFolder, '--open'],
  };
}
