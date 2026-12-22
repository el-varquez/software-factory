import { desktopOpenOf, desktopStepsOf } from './desktop.js';
import { appleScriptLinesOf } from './mac-terminal.js';
import { boardCommandOf, sessionsOf, TMUX_SESSION } from './sessions.js';
import { shellLineOf, shellQuote, tmuxCommandsOf } from './tmux.js';
import { windowsPathProblemOf, windowsTerminalLineOf } from './windows-terminal.js';

const TARGETS_BY_PLATFORM = new Map([
  ['win32', ['terminal', 'desktop']],
  ['darwin', ['terminal', 'tmux', 'desktop']],
]);
const VERSION_NUMBERS = /(\d+)\.(\d+)/;
const TMUX_MAJOR = 3;
const TMUX_MINOR = 2;
const WINDOWS_TERMINAL_MISSING = 'Windows Terminal (wt.exe) was not found. Install it with winget install Microsoft.WindowsTerminal, or pick Claude Code Desktop.';
const TMUX_MISSING = 'tmux was not found. Install it with brew install tmux.';
const TMUX_RUNNING = `A tmux session named ${TMUX_SESSION} is already running. Attach with tmux attach -t ${TMUX_SESSION}, or end it with tmux kill-session -t ${TMUX_SESSION}.`;
const DESKTOP_FAILED = 'Could not open Claude Code Desktop from here; open it yourself.';

const LAUNCHERS = {
  terminal: launchTerminal,
  tmux: launchTmux,
  desktop: launchDesktop,
};

export function targetsOf(platform) {
  return TARGETS_BY_PLATFORM.get(platform) ?? [];
}

export async function launch(target, config, { cloneDir, platform, dryRun = false, exec, print }) {
  const targets = targetsOf(platform);
  if (!targets.includes(target)) {
    print(`${target} is not available on this system. Pick one of: ${targets.join(', ')}.`);
    return 1;
  }
  return LAUNCHERS[target]({ config, plan: planOf(config, cloneDir), platform, dryRun, exec, print });
}

function planOf(config, cloneDir) {
  return {
    sessions: sessionsOf(config),
    projectsFolder: config.projectsFolder,
    board: boardCommandOf(config, cloneDir),
  };
}

function launchTerminal(run) {
  return run.platform === 'win32' ? launchWindowsTerminal(run) : launchMacTerminal(run);
}

async function launchWindowsTerminal(run) {
  const { projectsFolder } = run.plan;
  const problem = windowsPathProblemOf(projectsFolder);
  if (problem) {
    run.print(problem);
    return 1;
  }
  const line = windowsTerminalLineOf(run.plan.sessions, run.plan);
  if (run.dryRun) {
    run.print(`wt.exe ${line}`);
    return 0;
  }
  const where = await run.exec('where', ['wt.exe'], { cwd: projectsFolder });
  if (where.code !== 0) {
    run.print(WINDOWS_TERMINAL_MISSING);
    return 1;
  }
  return runInOrder(
    stepsOf('wt.exe', [[line]], { cwd: projectsFolder, verbatim: true }),
    run,
  );
}

async function launchMacTerminal(run) {
  const { projectsFolder } = run.plan;
  const scripts = appleScriptLinesOf(run.plan.sessions, run.plan);
  if (run.dryRun) {
    scripts.forEach((script) => run.print(`osascript -e ${shellQuote(script)}`));
    return 0;
  }
  return runInOrder(
    stepsOf('osascript', scripts.map((script) => ['-e', script]), { cwd: projectsFolder }),
    run,
  );
}

async function launchTmux(run) {
  const { projectsFolder } = run.plan;
  const commands = tmuxCommandsOf(run.plan.sessions, run.plan);
  if (run.dryRun) {
    commands.forEach((argv) => run.print(`tmux ${shellLineOf(argv)}`));
    return 0;
  }
  const options = { cwd: projectsFolder };
  const version = await run.exec('tmux', ['-V'], options);
  if (version.code !== 0) {
    run.print(TMUX_MISSING);
    return 1;
  }
  const versionProblem = tmuxVersionProblemOf(version.stdout);
  if (versionProblem) {
    run.print(versionProblem);
    return 1;
  }
  const existing = await run.exec('tmux', ['has-session', '-t', TMUX_SESSION], options);
  if (existing.code === 0) {
    run.print(TMUX_RUNNING);
    return 1;
  }
  const code = await runInOrder(stepsOf('tmux', commands, options), run);
  if (code !== 0) {
    return code;
  }
  run.print(`Attach with: tmux attach -t ${TMUX_SESSION}`);
  return 0;
}

function tmuxVersionProblemOf(stdout) {
  const printed = stdout.trim().replace(/^tmux\s+/, '');
  const match = VERSION_NUMBERS.exec(printed);
  if (match === null || !isBeforeMinimum(Number(match[1]), Number(match[2]))) {
    return null;
  }
  return `tmux ${printed} is older than ${TMUX_MAJOR}.${TMUX_MINOR}. Run brew upgrade tmux.`;
}

function isBeforeMinimum(major, minor) {
  if (major !== TMUX_MAJOR) {
    return major < TMUX_MAJOR;
  }
  return minor < TMUX_MINOR;
}

async function launchDesktop(run) {
  const open = desktopOpenOf(run.config);
  if (run.dryRun) {
    run.print(`${open.argv.join(' ')} (in ${open.cwd})`);
  } else {
    await openDesktop(open, run);
  }
  desktopStepsOf(run.config, run.platform).forEach((step) => run.print(step));
  return 0;
}

async function openDesktop(open, run) {
  const [program, ...args] = open.argv;
  const { code } = await run.exec(program, args, { cwd: open.cwd });
  if (code !== 0) {
    run.print(DESKTOP_FAILED);
  }
}

function stepsOf(program, argvs, options) {
  return argvs.map((argv) => ({ program, argv, options }));
}

async function runInOrder(steps, run) {
  for (const { program, argv, options } of steps) {
    const { code } = await run.exec(program, argv, options);
    if (code !== 0) {
      run.print(`Could not run ${program} (exit code ${code}).`);
      return 1;
    }
  }
  return 0;
}
