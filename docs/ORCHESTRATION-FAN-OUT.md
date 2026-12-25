# Fan out and fan in

Spawn parallel attempts across isolated worktrees with one command, compare their diffs, land the winner, and clean up the rest.

![Fan out spawns parallel worktrees under one groupId, collect compares their diffs, land merges the winner, and delete --group removes the rest](assets/automation/orchestration-fan-out.svg)

## Fan out

Use `--count` for identical attempts or `--agents` for a mixed fleet (hard cap: 10 from CLI, 5 from TUI fork `ctrl+a` `f`):

```bash
rove api add --repo "$PWD" --count 3 \
  --prompt "Simplify the auth flow. Commit when tests pass."

rove api add --repo "$PWD" --agents claude:2,codex:1 \
  --prompt "Simplify the auth flow. Commit when tests pass."
```

Each sibling gets its own worktree, branch, shared `groupId`, and `#i/N` title. Put the full brief and "commit your work" in `--prompt`; workers start cold without your conversation history. Stick to 3–4 attempts and one level of fan-out.

## Orient with `context`

Read live fleet state before acting instead of relying on memory:

```bash
rove api context --repo "$PWD" --text
```

Rows sort by urgency (`waiting-on-you`, `landing`, `ready-for-review`, `working`, `idle`, `unknown`) derived from reports, PR checks, and live engine activity. Omit `--text` for JSON.

Long-running workers can publish a non-interrupting status line with `rove api update --progress "running e2e suite"`, which shows on their `context --text` row.

## Fan in

Compare, merge the winner, and clean up the round:

```bash
rove api collect --task-ids <a>,<b>,<c> --pretty
rove api land --task-id <winner>
rove api delete --group <groupId> --wait
```

- `land` merges into the base repo's current branch, refuses a dirty base checkout, aborts cleanly on conflicts, and removes the winner's worktree by default.
- `delete --wait` removes worktrees while keeping git branches (pass `--delete-branch` to drop local branches too). With `--group`, one dirty sibling is reported without aborting the rest.
