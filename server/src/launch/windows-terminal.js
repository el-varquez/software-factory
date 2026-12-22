import path from 'node:path';
import { claudeArgvOf } from './sessions.js';

const RIGHT_COLUMN_SHARE = 0.3;
const SUBCOMMAND_SEPARATOR = ' ; ';
const FOCUS_FIRST_TAB = 'ft -t 0';
const UNSAFE_PATH_CHARACTERS = /[";]/;
const PATH_PROBLEM = 'On Windows the projects folder path cannot contain " or ;.';

export function splitSizesOf(rightColumnCount) {
  const sizes = [];
  for (let others = rightColumnCount - 1; others >= 1; others -= 1) {
    sizes.push(roundToFourDecimals(others / (others + 1)));
  }
  return sizes;
}

export function windowsPathProblemOf(folder) {
  return UNSAFE_PATH_CHARACTERS.test(folder) ? PATH_PROBLEM : null;
}

export function windowsTerminalLineOf(sessions, { projectsFolder, board }) {
  const projects = path.win32.resolve(projectsFolder);
  const [first, ...rightColumn] = sessions;
  return [
    `-w new ${paneOf(first, projects)}`,
    ...rightColumnSplitsOf(rightColumn, projects),
    boardTabOf(board, projects),
    FOCUS_FIRST_TAB,
  ].join(SUBCOMMAND_SEPARATOR);
}

function roundToFourDecimals(value) {
  return Math.round(value * 10000) / 10000;
}

function rightColumnSplitsOf(rightColumn, projects) {
  const sizes = splitSizesOf(rightColumn.length);
  return rightColumn.map((session, index) =>
    index === 0
      ? verticalSplitOf(session, projects)
      : horizontalSplitOf(session, sizes[index - 1], projects),
  );
}

function verticalSplitOf(session, projects) {
  return `sp -V -s ${RIGHT_COLUMN_SHARE} ${paneOf(session, projects)}`;
}

function horizontalSplitOf(session, size, projects) {
  return `sp -H -s ${size} ${paneOf(session, projects)}`;
}

function paneOf(session, projects) {
  const claudeCommand = claudeArgvOf(session).join(' ');
  return `--title ${session.name} --suppressApplicationTitle -d "${projects}" cmd.exe /s /k "set FACTORY_LANE=${session.name}&& ${claudeCommand}"`;
}

function boardTabOf(board, projects) {
  const [runtime, script] = board.argv;
  const scriptPath = script.replaceAll('/', '\\');
  const cloneDir = path.win32.resolve(board.cwd);
  // wt.exe reads the line a second time and drops plain inner quotes
  return `nt --title Board --suppressApplicationTitle -d "${cloneDir}" cmd.exe /s /k "${runtime} ${scriptPath} --projects \\"${projects}\\" --open"`;
}
