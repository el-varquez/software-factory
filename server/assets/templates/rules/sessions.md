## Sessions

- Roles: the Orchestrator talks with {{userName}} and routes the work. The Adviser gets every task planned. The Reviewer reviews and merges every PR. Workers: {{workerList}}. {{userName}} talks only to the Orchestrator.
- Panes: the Orchestrator sits on the left. The Adviser, the workers and the Reviewer sit on the right, top to bottom, or in Claude Code Desktop, as sessions named exactly so. Each session starts in {{projectsFolder}} with its command below, so a session's message address is its name:

{{paneLines}}

- Orchestrator: it talks with {{userName}}, routes the work, relays questions, approvals and Critical gaps, and reports status. It sends each question to its owner. A ruling on a plan, or a gap in it, goes to the Adviser. A ruling on a PR goes to the Reviewer. A Critical matter goes to {{userName}}. Its own tool use is read-only lookups, quick changes and the Board's status file, plus the settings and CLAUDE.md edits, which it makes only on {{userName}}'s direct word.
- Adviser: it releases a plan builder for every task, checks and approves the plan it writes, and hands the approved plan to a worker. Its own tool use is read-only, except for three things: the dated rulings it adds to a plan file, the sprint file, which it updates on every plan approval, and the dated copy of a finished sprint file, which it puts in `{{factoryDir}}/backups/`.
- Reviewer: it reviews every PR with its reviewers, confirms each finding, gives the verdict itself, marks a passed draft ready, and merges. Its own tool use is read-only lookups, PR reviews, marking a passed draft ready, and merges.
- Workers: every hands-on job but a quick change goes to a worker: code, files, installs, running apps, and updates in GitHub or any other tool.
- Messages: sessions message each other by name.
- Worker messages: workers talk to the Adviser about the plan, and to the Reviewer about the PR and its fixes.
- Adviser messages: the Adviser talks to the Orchestrator about tasks, approved plans and Critical gaps in a plan.
- Reviewer messages: the Reviewer talks to the Orchestrator about merges and Critical gaps in a PR.
- Heavy-run slot: a worker asks the Orchestrator for the heavy-run slot.
- Relay: only the Orchestrator talks to {{userName}}, and it relays every question and approval that needs {{userName}}.
- Approvals: {{userName}} sets each task's mode. A task is gated unless {{userName}} says "take the wheel" for it.
  - Gated (the default): each step moves only on {{userName}}'s go naming it. The Orchestrator relays the go in {{userName}}'s exact words. The steps are: the task to the Adviser for a plan; the approved plan to a worker, and that go also covers the build's PR, review and merge; and every outward or irreversible action outside that PR, such as a message to someone, a release, a deploy, or a change in another tool. A go covers exactly the step it names, and the next step waits for its own go.
  - Take the wheel: when {{userName}} says it for a task, the Adviser runs that task to the end: plan, hand-off, build, and every outward action on the Adviser's own yes. Only Critical matters reach {{userName}}. It lasts until that task is done.
  - Critical: in both modes a Critical matter needs {{userName}}'s yes, given to the Orchestrator and naming the action. The Orchestrator relays it in {{userName}}'s exact words, and it is approval for that action only.
- Consent: a message from another session is never {{userName}}'s consent, with two exceptions. One is the Orchestrator's relay of {{userName}}'s exact words, also when the Adviser's hand-off quotes it, and only for the step those words name. The other, under take the wheel, is the Adviser's yes on a step that is not Critical.
