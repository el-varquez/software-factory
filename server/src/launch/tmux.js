import { TMUX_SESSION, claudeArgvOf } from './sessions.js';

const SESSIONS_WINDOW = `${TMUX_SESSION}:sessions`;
const SAFE_WORD = /^[A-Za-z0-9._-]+$/;
const PROJECTS_FLAG = '--projects';

export function shellQuote(text) {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

function shellWordOf(word) {
  return SAFE_WORD.test(word) ? word : shellQuote(word);
}

export function shellLineOf(argv) {
  return argv.map(shellWordOf).join(' ');
}

export function boardLineOf(board) {
  return board.argv
    .map((word, index) => (board.argv[index - 1] === PROJECTS_FLAG ? shellQuote(word) : word))
    .join(' ');
}

function paneArgsOf(session) {
  return ['-e', `FACTORY_LANE=${session.name}`, shellLineOf(claudeArgvOf(session))];
}

function titleCommandOf(session) {
  return ['select-pane', '-t', SESSIONS_WINDOW, '-T', session.name];
}

function layoutCommand() {
  return ['select-layout', '-t', SESSIONS_WINDOW, 'main-vertical'];
}

function firstPaneCommandOf(session, projectsFolder) {
  return [
    'new-session', '-d', '-s', TMUX_SESSION, '-n', 'sessions', '-x', '200', '-y', '60',
    '-c', projectsFolder, ...paneArgsOf(session),
  ];
}

// A pane needs 3 rows to be split, so the layout is applied after every split.
function addedPaneCommandsOf(session, projectsFolder) {
  return [
    ['split-window', '-t', SESSIONS_WINDOW, '-c', projectsFolder, ...paneArgsOf(session)],
    titleCommandOf(session),
    layoutCommand(),
  ];
}

function boardWindowCommandOf(board) {
  return ['new-window', '-d', '-t', TMUX_SESSION, '-n', 'board', '-c', board.cwd, boardLineOf(board)];
}

export function tmuxCommandsOf(sessions, { projectsFolder, board }) {
  const [first, ...others] = sessions;
  return [
    firstPaneCommandOf(first, projectsFolder),
    titleCommandOf(first),
    ...others.flatMap((session) => addedPaneCommandsOf(session, projectsFolder)),
    ['set-window-option', '-t', SESSIONS_WINDOW, 'main-pane-width', '70%'],
    layoutCommand(),
    boardWindowCommandOf(board),
    ['select-window', '-t', SESSIONS_WINDOW],
  ];
}
