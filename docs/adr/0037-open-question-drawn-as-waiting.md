# 0037: A session's unanswered question is drawn as waiting by the session list

Status: accepted (2026-12-28)

## Context

An agent asks the owner a question with `rove api gate-raise` and stops. The Inbox lists it under Decisions, but the session's row status came out `idle` (or `unseen` until opened), so in a sidebar of twenty sessions nothing said that one was blocked on the owner.

The daemon's row status `needs-input` cannot carry this. It means the engine has a menu on screen: the prompt queue holds messages back for it (`handlers-queue.ts`), and `send` refuses to type into it (`send-menu-guard.ts`). A gate's answer is itself delivered as a message, so marking the tab `needs-input` would hold back the answer it is waiting for.

## Decision

1. The daemon and the bridge keep the row status as it is.
2. rove-web's session list reads the open gates it already receives and draws the row as waiting (`withOpenAsks` in `packages/rove-web/src/rail/rail-asks.ts`). Sorting by "Needs you first", grouping by state and the dot on the folded sidebar read the same rows.
3. Only a quiet row changes (`idle`, `unseen`). A running session, a failure and a rate limit keep their own mark, a bot keeps its own count, and a question that was answered or put off is not waiting on the owner.

## Consequences

The terminal sidebar and the native clients still show such a session as idle. If they should match, give the daemon a row status of its own for "asked the owner" instead of reusing `needs-input`.
