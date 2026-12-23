# ADR 0032 — One path for sessions here and on another machine

- Status: accepted
- Date: 2026-12-21

## Context

The bridge sent `rove api` verbs to the machine a session is on, but sent daemon requests to the local daemon. For a session elsewhere those failed with "task not found", or answered as if there were no pull request, checks or events. Its questions never reached the inbox.

## Decision

1. `RPC_HOME` (`packages/rove-core/src/machines/rpc-home.ts`) says for every daemon request where it runs: with the session, with an inbox item, or here. It is typed over all request names, so a new request without an entry fails the typecheck.
2. A session no machine lists is an error. It is never treated as local. A request that only works here is refused for a session elsewhere (`MACHINE_UNSUPPORTED`).
3. A request is sent once. Failing to connect is `MACHINE_UNREACHABLE` (nothing happened). A drop after sending is `MACHINE_NO_ANSWER` (unknown), and nothing retries it.
4. An unknown request or verb is `MACHINE_VERSION_SKEW`, never an empty result.
5. The hub daemon subscribes to each machine's `row.status` and `attention.inbox`, reads `status.list` and `gate.list`, and publishes them on the `machines` channel. The bridge merges them into the same tasks payload the page and phone alerts read. The relay already allows all four. Older daemons lack some of them, and then those sessions show only what they showed before.
6. A machine counts as online only after its inbox is read. The first look at a machine rings nothing, and while it is away its sessions keep their last state, so a reconnect rings only for what changed.
7. Two machines can both have a gate `g-1`. A gate from elsewhere is `g-1@<alias>` on the web, and the bridge takes the suffix off before answering there.
8. Land on a session elsewhere means push and open a PR. The dialog reads the preflight there and names an open, merged or unread PR. The state of the main checkout there does not matter, because nothing is merged into it.
9. A session whose agent is here and whose code is there has two records: the one you see, and an unlisted one there that owns the branch. `RPC_HOME` marks the requests about code (`code`: land, sync, rename branch, pull request, checks), and the bridge sends those to the record that owns the branch. The visible row takes its branch, changes and pull request from that record. When the record cannot be found, the request is an error.
10. What cannot work there (fork, open in editor) stays in the menu, dimmed, with the reason. Its shortcut says the same.
11. The CLI and the TUI finish such a session the same way (`machines/code-there.ts`): `land` pushes and opens a PR there, `sync` syncs there, and flags that only mean something for a merge are refused. If the link to the other record is lost, or the session sits in an existing folder there and so owns no branch, or it covers several repositories (a push covers one), nothing runs and the error says where to finish.
12. Over stdio and the relay, each process listens on its own sockets (`d.<pid>.sock`, `p.<pid>.sock`). Stdio machines used to share `daemon.sock`: the web bridge took the path from the hub daemon, and when the bridge exited the path was dead while the daemon still believed it was listening, so the machine stayed offline until some process bound it again. Over plain SSH the shared path stays, because the detached SSH master owns it and outlives every process.
13. A web message to a session elsewhere carries its `once` key, so that machine's daemon can tell a repeat from a new message; an older daemon ignores it. When the link drops before the answer, the message is marked unsure, not unsent. It carries no question id. The page has none: the bridge reads a bot's live state (and the open question's id) from files on its own disk, and rows from another machine do not say they are bots. The message therefore goes as one that is not an answer, and that machine's host keeps an open question in the Inbox instead of closing it. An older host there can still take pasted text as the answer to a question that opens at that moment.
