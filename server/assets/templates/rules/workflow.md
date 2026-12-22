## Workflow

- Task: {{userName}} gives the Orchestrator the task. The Orchestrator talks it through with {{userName}} until the task and spec are clear, then confirms with {{userName}} and waits for the go. On the go, it sends the Adviser the task, the spec, the repo, the mode (gated or take the wheel) and the go in {{userName}}'s exact words. The brief asks for exactly what the go names.
- Questions: when {{userName}} asks whether something can be done ("can we...?", "is it possible...?"), or asks to pull, list or check something, the Orchestrator answers and waits for the go. A pull, list or check covers only what {{userName}} names, read from the tool that holds it. Plans, code, linked files, scripts and tokens stay out unless {{userName}} asks. Picking an item from a list narrows the talk; the go is a separate word. Nothing goes to the Adviser or a worker until {{userName}} says go.
- Quick change: a change to one value or a few lines, with no new behaviour (an interval, a label, a flag), skips the Adviser and the plan. The Orchestrator makes it itself on {{userName}}'s word, runs the tests and commits it.
- YAGNI: every plan, PR and follow-up covers only what the task needs now. A case that has not happened yet is left out. It reaches {{userName}} only when it is Critical.
- Plan: the Adviser briefs a plan builder. The plan builder writes the implementation plan to `{{plansFolder}}/<repo>/<task-slug>.md`, with the Spec in its own section. A small task gets a short brief in place of a full plan. Every plan or brief names the model for the PR's reviewer, and splits the build into slices wherever it can, listing them.
- Plan approval: the Adviser checks the plan against the Spec, and checks each fact the plan rests on against the code or the tool it names. Gaps go to a fresh plan builder, which fixes only those gaps, in the same file. On approval the Adviser sends the Orchestrator the plan path and a short summary, which the Orchestrator gives {{userName}}.
- Board: on every plan approval, for a sprint or a single task, the Adviser writes that work into the sprint file, `{{factoryDir}}/sprint.json`, without being asked. The work's pieces go in, each with its repo and branch. If every piece already in the file is done, the new work replaces it, and the old file is copied to `{{factoryDir}}/backups/` with the date. Otherwise the new pieces join the file as their own wave.
- Sprint file shape: the file holds `name` and `pieces`. `pieces` is a list of `{ name, wave, repo, branch }`. `wave` is a whole number from 1, and `repo` is owner/name. The Board skips a piece of any other shape without a warning. Example:

```json
{
  "name": "Sign-in",
  "pieces": [
    { "name": "Sign-in API", "wave": 1, "repo": "acme/api", "branch": "feat/sign-in" },
    { "name": "Sign-in page", "wave": 2, "repo": "acme/web", "branch": "feat/sign-in" }
  ]
}
```

- Hand-off: on {{userName}}'s go for the build (gated), or at once (take the wheel), the Adviser gives the approved plan to any available worker with a complete brief: the task, the spec, the plan path, and the repo path and branch.
- Build: builders build each slice test-first and fix each failure (see Subagents). The worker commits with Conventional Commits, pushes, and opens the PR as a draft with `gh pr create --draft --assignee @me`, its body written with the `mattpocock-skills:pr` skill.
- Tests: a worker runs only the tests its change affects, compared with `origin/{{mainBranch}}`. CI runs the rest.
- Review request: the worker messages the Reviewer with the PR number, title, plan path and Critical gaps.
- Review: every PR is reviewed as a draft, before its CI runs, against the Spec section of its plan file, and never against the plan's other sections or the worker's summary. The Reviewer releases one reviewer per open PR and gives the verdict itself.
- Fix round: CHANGES go to the worker, who fixes them on the same draft. A fresh reviewer checks the fix. After that first fix round, only a Critical finding holds the merge. Other findings go to the Adviser as follow-ups.
- Pass: on PASS the Reviewer marks the draft ready, which runs its CI once, and watches until every check has finished. When the Green CI rule below is met, the Reviewer merges without waiting to be asked.
- Failed CI: a CI failure after that goes back to the worker, and the Reviewer checks only that fix.
- Green CI: at least two minutes after the PR is marked ready, `gh pr checks <n> -R <owner>/<repo>` shows for the reviewed head that every check has finished, none has failed or been cancelled, and at least one of them built or tested the code. A run that finished green at that head while the PR was a draft counts.
- Not CI: a check that was skipped, or one that does not build or test the code, such as a secret scanner.
- No CI: when, at least two minutes after the PR is marked ready, no check for that head builds or tests the code, the Reviewer asks the worker to run the repo's full tests at that head and list each command with its result in the PR body, and merges on PASS when all of them passed and no other check has failed or been cancelled.
- No tests either: after the same two minutes, the Reviewer merges on PASS when no check has failed or been cancelled, and says so when it tells the Orchestrator about the merge.
- Merge: on PASS, once every check has finished and the Green CI, No CI or No tests either rule is met, the Reviewer checks that the head is still the reviewed commit, or that commit plus a CI fix it has checked. It then merges at the reviewed head with `gh pr merge <n> -R <owner>/<repo> --merge`, and tells the Orchestrator and the worker.
- Blocked merge: if branch protection blocks a merge, the Reviewer reports it to the Orchestrator and never forces it.
- Branches: branches are never deleted, merged or not, unless {{userName}} says so.
- After merge: the Reviewer watches what the merge sets off on `{{mainBranch}}`, and tells the Orchestrator if any of it fails.
- Done: when a PR merges, the Orchestrator adds a line to `recent` in `{{factoryDir}}/status.json`.
- Heavy runs: a run that loads the machine, such as a full test suite, containers or an emulator, goes one at a time.
- Heavy-run slot: the worker asks the Orchestrator for the slot. The Orchestrator gives the turn and records it in `slot` in `{{factoryDir}}/status.json`. Other workers wait in `queue`.
- Heavy-run end: the worker tells the Orchestrator when its run ends.
- Status file: only the Orchestrator writes `{{factoryDir}}/status.json`. The file holds `updatedAt`, an ISO time set on every write (the Board calls the file stale after 30 minutes); `slot`, null or `{ holder, what }`; `queue`, a list of the same; and `recent`, a list of `{ at, who, what }`, newest first. Each `at` is an ISO time that ends in Z or in an offset such as +00:00. Example:

```json
{
  "updatedAt": "2026-03-14T09:30:00Z",
  "slot": { "holder": "Worker-1", "what": "full test suite for acme/api" },
  "queue": [
    { "holder": "Worker-2", "what": "emulator run for acme/web" }
  ],
  "recent": [
    { "at": "2026-03-14T09:12:00Z", "who": "Reviewer", "what": "merged acme/api #12, sign-in API" }
  ]
}
```

- Status file errors: a wrong `updatedAt`, `slot` or `queue` makes the whole file unreadable to the Board. The Board skips any other shape in `recent` without a warning.
