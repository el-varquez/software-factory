# Software Factory

## What it is

Software Factory runs a set of Claude Code sessions that plan, build and review code in one projects folder. It runs on Windows and macOS.

- **Orchestrator** talks with you, routes each task, relays questions and approvals, and reports status. It is the only session that talks to you.
- **Adviser** has a plan builder write the plan for every task, checks each plan, and hands the approved plan to a worker.
- **Workers** build the plan. A worker writes no code itself. It gives each slice of the plan to a builder subagent, runs the tests, commits, pushes and opens a draft pull request.
- **Reviewer** reviews every pull request against the spec in its plan, and merges it when the review passes and CI is green.

The work runs in this order: task, plan, build, draft pull request, review, merge. By default each step waits for your go. Say "take the wheel" for a task, and the Adviser runs that task to the end.

```mermaid
flowchart TD
    You([You])
    Merged([Merged])

    subgraph planning[" "]
        Adviser -.-> PlanBuilder[plan-builder]
    end
    subgraph building[" "]
        Workers -.-> Builder[builder]
    end
    subgraph reviewing[" "]
        Reviewer -.-> PrReviewer[pr-reviewer]
    end

    You <-->|"tasks, questions, approvals"| Orchestrator
    Orchestrator -->|"the task, on your go"| Adviser
    Adviser -->|"the approved plan, on your next go"| Workers
    Workers -->|"draft pull request"| Reviewer
    Reviewer -->|"changes to make"| Workers
    Reviewer -->|"review passed, CI green"| Merged
```

Dotted lines lead to the subagents a session releases. With "take the wheel", the Adviser does not wait for your next go.

A gap that is not Critical gets a safe default. Only Critical matters reach you. The Critical list is under [The config](#the-config).

Built for the Claude Max and Ultra plans: by default it runs six sessions at once, plus their subagents.

## Must-haves

Setup checks these first and reports every miss at once:

- Node.js 24 or later.
- Claude Code 2.1.337 or later, signed in.
- git, with a name and an email for your commits.
- The GitHub CLI (`gh`), signed in.
- The plugins superpowers and mattpocock-skills, installed and turned on.

Install a missing tool with these commands:

| Tool | Windows | macOS |
|---|---|---|
| Node.js | `winget install OpenJS.NodeJS.LTS` | `brew install node` |
| Claude Code | `irm https://claude.ai/install.ps1 \| iex` (in PowerShell) | `curl -fsSL https://claude.ai/install.sh \| bash` |
| git | `winget install Git.Git` | `xcode-select --install` |
| GitHub CLI | `winget install GitHub.cli` | `brew install gh` |

Install the plugins on either system with `claude plugin install superpowers --marketplace anthropics/claude-plugins-official`. Use `mattpocock-skills` in place of `superpowers` for the second plugin.

Setup offers to run these fixes for you. It asks `Run it now? <command> [y/N]` for each one. It runs the command only on `y` or `yes`.

| Miss | Command setup offers |
|---|---|
| Claude Code is not signed in | `claude auth login` |
| GitHub CLI is not signed in | `gh auth login` |
| superpowers is not installed | `claude plugin install superpowers --marketplace anthropics/claude-plugins-official` |
| mattpocock-skills is not installed | `claude plugin install mattpocock-skills --marketplace anthropics/claude-plugins-official` |
| git has no name | `git config --global user.name "<the text typed>"` |
| git has no email | `git config --global user.email "<the text typed>"` |

For a git value, setup asks for the name or email first, then shows the command with the text you typed. For any miss not in this table, setup prints the fix and stops. A no, or a command that fails, also stops setup.

Apart from the projects folder, these fixes are the only things setup changes: the sign-ins, the plugin installs and the git settings.

## Install

```
git clone https://github.com/el-varquez/software-factory.git
cd software-factory
npm run setup
```

Setup asks for the projects folder, unless you give it with `--projects`. The folder must already exist. `~` works only where your shell expands it, so at setup's own question, and on Windows, type the whole path, such as `C:\work\projects`. Setup refuses:

- your home folder, or a drive or filesystem root;
- your Claude config folder (`~/.claude`, or the one `CLAUDE_CONFIG_DIR` names), or a folder inside it;
- a folder whose own `.claude` is that config folder;
- the clone, or a folder inside it.

On Windows, the path must not contain `"` or `;`.

On the first run, setup asks these questions. A flag answers its question, and Enter takes the default in brackets.

1. Your name.
2. How many workers, 1 to 6. Default 3.
3. The worker names, comma-separated. Default `Worker-1, Worker-2, Worker-3`.
4. The model and effort of the Orchestrator, the Adviser, the workers and the Reviewer, in that order.

| Role | Model | Effort |
|---|---|---|
| Orchestrator | `sonnet` | `medium` |
| Adviser | `opus` | `medium` |
| Workers | `opus` | `medium` |
| Reviewer | `opus` | `medium` |

The model accepts `opus`, `sonnet`, `haiku` or a full model id. The effort accepts `low`, `medium`, `high`, `xhigh` or `max`.

After those questions, setup asks where the sessions should open. It asks on every run. Type the number of your choice. Enter has no default there. On Windows the choices are 1 Windows Terminal, 2 Claude Code Desktop and 3 not now. On macOS they are 1 Terminal, 2 tmux, 3 Claude Code Desktop and 4 not now. `--launch` answers this question, and with `--yes` it is not asked.

Flags answer the questions above. `--yes` and `--dry-run` change how setup runs. Together, `--projects`, `--user-name` and `--yes` leave no question. `--user-name` is not needed once there is a config file.

| Flag | What it does |
|---|---|
| `--projects <dir>` | answers the projects folder question |
| `--user-name <name>` | answers the name question |
| `--workers <n>` | answers the worker count question, 1 to 6 |
| `--worker-names a,b,c` | answers the worker names question, comma-separated, and the worker count question too |
| `--yes` | accepts every default and offers no fixes, so a missing tool stops setup. With no `--user-name` and no config file, setup stops. With `--yes`, setup opens no sessions unless `--launch` is given too. |
| `--launch none\|terminal\|tmux\|desktop` | answers the question where the sessions should open. `none` opens nothing. |
| `--dry-run` | prints every planned write, backup and launch command. It still asks its questions, writes nothing and offers no fixes. |

Models and efforts have no flag. Change them in the config file.

Put the flags after `--`, as the example below does. npm keeps some flags for itself: `npm run setup --dry-run`, without the `--`, starts setup for real.

This example sets up `~/projects` for Ana with every default and opens nothing. Create the folder first, since it must exist:

```
npm run setup -- --projects ~/projects --user-name Ana --yes --launch none
```

## What setup writes

Setup writes these into the projects folder:

```
<projects>/CLAUDE.md
<projects>/.claude/factory/        factory.md, sessions.md, workflow.md, critical.md, subagents.md
<projects>/.claude/agents/         plan-builder.md, builder.md, pr-reviewer.md
<projects>/.claude/settings.json
<projects>/.claude/skills/software-factory-board/
<projects>/.factory/               config.json, status.json, lanes/, backups/
<projects>/plans/
```

- `CLAUDE.md` gets one import line for the rules. If the file already exists, setup keeps its text and adds only that line.
- `.claude/settings.json` gets one value in `env`, `FACTORY_DIR`. Its other settings stay.
- The plans folder (`plansFolder` in the config) is created if it is missing.

Before setup changes a file, it copies the old one to `<projects>/.factory/backups/<YYYY-MM-DD-HHmmss>/`, at the same path relative to the projects folder. It prints `Kept your old copy as <backup path>`.

Running setup again with the same config changes nothing and makes no backup. It prints `Unchanged` for the files it writes itself, but no line for `CLAUDE.md`, `settings.json` and `status.json` when they need no change.

After you run `git pull` in the clone, run setup again with the same `--projects` folder.

## The config

Setup keeps the settings in `<projects>/.factory/config.json`. To change one, edit the file, then run:

```
npm run setup -- --projects <dir>
```

Setup reads the edited file and asks no questions about the config. It still asks where the sessions should open, unless `--launch` or `--yes` is given. It rewrites only the files that change.

| Key | What it is | Default |
|---|---|---|
| `version` | the config format. Only `1` is accepted. | `1` |
| `userName` | your name, 1 to 60 characters | asked on setup |
| `projectsFolder` | the projects folder, as an absolute path. It must be the folder the config file sits in. | the folder you chose |
| `plansFolder` | the folder for plan files, as an absolute path | `<projectsFolder>/plans` |
| `mainBranch` | the default branch of your repos. Letters, digits, `.`, `_`, `/` and `-`. It cannot start with `-`. | `main` |
| `workers` | 1 to 6 worker names. Each starts with a letter, then has letters, digits or hyphens, up to 24 characters. Names are unique, and none is `Orchestrator`, `Adviser` or `Reviewer` in any case. | `["Worker-1","Worker-2","Worker-3"]` |
| `models.sessions.orchestrator`, `.adviser`, `.workers`, `.reviewer` | the model and effort of each session, both required: `{ "model": "opus", "effort": "medium" }` | Orchestrator `sonnet` and `medium`; the others `opus` and `medium` |
| `models.planBuilder` | the model of the plan builders | `sonnet` |
| `models.planBuilderCritical` | the model alias for a plan of a task that touches Critical work, and for a plan revised after two failed checks | `opus` |
| `models.builder` | the model of the builders | `haiku` |
| `models.builderEffort` | the effort of the builders | `xhigh` |
| `models.builderFix` | the model alias for a fix builder, after two failed fixes on the same failure | `sonnet` |
| `models.reviewer` | the model of the PR reviewers | `sonnet` |
| `models.docsReviewer` | the model alias for the reviewer of a docs-only PR | `haiku` |
| `models.lookup` | the model alias for lookups | `sonnet` |
| `critical` | what counts as Critical. 1 to 12 lines, each up to 200 characters. | the five lines below |
| `board.port` | the port of the Board page, 1024 to 65535 | `4317` |
| `board.repos` | the GitHub repos the Board reads, each as `owner/repo` | `[]` |

A model name is an alias, such as `opus`, or a full model id, up to 64 letters, digits, `.`, `_`, `-`, `[` or `]`. A model alias is lowercase letters only. An effort is `low`, `medium`, `high`, `xhigh` or `max`. The config rejects any key it does not know.

The five default Critical lines:

- money or other figures people rely on could come out wrong;
- data could be lost, overwritten or filed in the wrong place;
- a secret or private data could leak;
- something live (a deploy, an automation, a form) could break;
- the spec and the plan disagree, or are silent where there is no safe default.

## Launch

Each day, start the sessions with:

```
npm run launch -- --projects <dir> --target <terminal|tmux|desktop>
```

Each session starts in the projects folder, with the name of its role and the model and effort the config sets for it.

| Target | What it opens | Runs on |
|---|---|---|
| `terminal` | On Windows, one Windows Terminal window: the Orchestrator on the left, and the Adviser, the workers and the Reviewer in a right column, top to bottom. A second tab runs the Board page. On macOS, one Terminal window for each session and one for the Board. | Windows and macOS |
| `tmux` | A detached tmux session named `software-factory`. Its `sessions` window has the Orchestrator at 70 % of the width, with the other sessions stacked beside it. Its `board` window runs the Board page. | macOS |
| `desktop` | Claude Code Desktop, opened on the projects folder. | Windows and macOS |

- On Windows, the `terminal` target needs Windows Terminal: `winget install Microsoft.WindowsTerminal`.
- The `tmux` target needs tmux 3.2 or later: `brew install tmux`. After launch, attach with `tmux attach -t software-factory`. If that session is already running, launch stops. Attach to it, or end it with `tmux kill-session -t software-factory`.
- Desktop cannot open or name sessions from a script. The `desktop` target opens Desktop on the projects folder, then prints the steps to finish by hand, with your session names, models and effort levels.
- Add `--dry-run` to print the exact commands, or the Desktop steps, and run nothing.

## The Board

The Board shows what each session reports, the sprint and the heavy-run slot. Each way to open it needs setup to have run first.

- **Pane**: in the Orchestrator session, type `/factory`.
- **Page**: `npm run page -- --projects <dir> --open` serves the Board on `127.0.0.1`, at the port in `board.port` (4317 by default), and `--open` opens it in your browser.
- **Terminal**: `npm run board -- --projects <dir>` draws the Board in the terminal.

The first session in the projects folder asks you to trust the folder. Accept it once. Until you do, the rules, the agents and the Board do not load.

## Messages between sessions

Sessions message each other by name. Messages need:

- Claude Code 2.1.337 or later in every session;
- every factory session in the same permission-mode class: all asking for approval, or all skipping it;
- sessions outside Claude Code Desktop over WSL or SSH, since a session running there cannot take part.

A message from a session in another class is held. Desktop cannot show the approval it needs, so the message waits and is dropped.

## Limits

- The Board learns each session's name from Claude Code's local session registry. That registry is not a documented interface, so a Claude Code update can change it. Terminal and tmux sessions also set `FACTORY_LANE` to their name.
- If an organization's managed settings stop the Board plugin from loading, the Board stays empty. The rest of the factory still works.
- The Board plugin does not run in Claude Code Desktop WSL or SSH sessions.
- A message from a session in another permission-mode class is held.
- If you set `CLAUDE_CODE_EFFORT_LEVEL` yourself, it wins over every effort level in the config, including those of the subagents.
- On macOS, setup and the launchers are covered by automated tests only. Nobody has run the whole factory by hand on a Mac yet.

## Remove it

1. Delete the factory's own files: `factory.md`, `sessions.md`, `workflow.md`, `critical.md` and `subagents.md` in `<projects>/.claude/factory/` (delete the folder too if it is then empty), the three agent files `plan-builder.md`, `builder.md` and `pr-reviewer.md` in `<projects>/.claude/agents/`, and `<projects>/.claude/skills/software-factory-board/`.
2. Take the import line out of `<projects>/CLAUDE.md`, and take `FACTORY_DIR` out of `env` in `<projects>/.claude/settings.json`.
3. Copy back the files you had before setup, if any. For each one, your copy is in the oldest folder of `<projects>/.factory/backups/` that holds it. A later backup holds whatever was there before that run. Usually that is the factory's version, perhaps with your own later changes. For example, your own `builder.md` goes back to `<projects>/.claude/agents/`. Do not copy back `CLAUDE.md` or `settings.json`: setup only added a line or a value to them, and step 2 took it out.
4. Delete `<projects>/.factory/` last, because it holds the only backups.
5. Delete `<projects>/plans/` only if you do not want its plan files.

## Licence

The code is under the [MIT licence](LICENSE).
