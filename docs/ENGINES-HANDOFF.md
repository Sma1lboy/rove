# Automatic handoff

When an engine hits its usage limit, Rove can start the next one on your list in the same folder and branch, and tell it what was going on.

![Claude hits its limit halfway through a session; Codex takes over in the same worktree with the last request and recent conversation, and Claude is available again after its limit resets](assets/sessions/engine-handoff.svg)

**The next engine receives your last request, the recent conversation and the path to the transcript.** List only engines you trust with that.

## Turn it on

It is off by default. Run `rove config` and list your engines in order:

```json
"engineFallback": "codex:gpt-6.3-astra,claude:claude-sonnet-5-5,antigravity"
```

Each entry is an engine id, with an optional `:model`. `rove api engine-list --status` shows which ones are installed. Rove switches only when the engine that stopped is on the list too.

## What happens at a limit

1. Rove picks the first engine on the list that is installed and has quota.
2. It starts a child session on it, in the same folder and branch.
3. You get one notice. The old conversation stays as it was.

Do not keep working in both. They share the same files.

An engine that fails to start before doing any work is replaced the same way. An engine without a known reset time is tried again after an hour.

## When it does not switch

- A question is waiting for your answer.
- The session is archived, done, or belongs to a connector or routine. Routines have [their own fallback](ROUTINES-SESSIONS.md#engine-fallback).
- The provider is overloaded, which is not a usage limit.
- Every engine on the list is out of quota. Rove can still resume the original session when its limit resets.

## Switch by hand

Press `ctrl+a` `c` in the TUI, or choose **Continue in another engine…** from the session's menu in the browser ([When a coding agent hits its usage limit](GUIDE-USAGE-LIMIT.md)).

## See also

- [Quota across accounts](ENGINES-QUOTA.md)
- [Resume and fork conversations](ENGINES-RESUME.md)
