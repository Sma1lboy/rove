# PR checks

Once the session's branch has an open pull request, **Files** shows a **Checks** section: how many checks passed, failed, or are running, and whether the PR can merge.

![Files reads PR checks and review status, surfaces matching action buttons, and prefills the agent prompt without sending until you press Enter](assets/clients/pr-checks-actions.svg)

- `[ log ]` beside a failed check shows its log.
- `[ refresh ]` re-reads the status now.

The buttons under the file list write a prompt for the agent. Nothing is sent until you press Enter.

| Button | Shown when |
|---|---|
| `[ commit ]` | There are uncommitted changes |
| `[ create PR ]` | There is no PR yet |
| `[ resolve conflicts ]` | The PR conflicts with its base |
| `[ fix CI ]` | Checks are failing. The prompt includes their logs |
| `[ address comments ]` | A reviewer requested changes. The prompt includes the open threads |
| `[ archive ]` | The PR is merged |
