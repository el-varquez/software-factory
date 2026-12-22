import { claudeArgvOf } from './sessions.js';
import { boardLineOf, shellLineOf, shellQuote } from './tmux.js';

export function appleQuote(text) {
  return text.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function sessionShellTextOf(session, projectsFolder) {
  const claudeLine = shellLineOf(claudeArgvOf(session));
  return `cd ${shellQuote(projectsFolder)} && FACTORY_LANE=${session.name} ${claudeLine}`;
}

function boardShellTextOf(board) {
  return `cd ${shellQuote(board.cwd)} && ${boardLineOf(board)}`;
}

function doScriptLineOf(shellText) {
  return `tell application "Terminal" to do script "${appleQuote(shellText)}"`;
}

export function appleScriptLinesOf(sessions, { projectsFolder, board }) {
  return [
    ...sessions.map((session) => doScriptLineOf(sessionShellTextOf(session, projectsFolder))),
    doScriptLineOf(boardShellTextOf(board)),
  ];
}
