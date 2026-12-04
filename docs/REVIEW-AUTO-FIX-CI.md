# Auto-fix CI

**Auto-fix CI sends prompts to your agent without asking you.** When checks fail, Rove types the failing logs into the session, and the agent edits and pushes under its own permission settings.

![Failing PR checks wait for the agent to finish its turn, send logs up to 3 attempts on new commits, reset when checks pass, or stop with an Inbox alert after 3 tries](assets/clients/auto-fix-ci.svg)

Turn it on with `[ auto-fix CI ]` under Checks, or:

```bash
rove api update --auto-fix-ci on
```

It waits for the agent to finish its current turn, tries once per commit, and stops after 3 tries with an Inbox alert. Passing checks reset the count.
