# ADR 0033 — Project docs keep their history as whole files, and name an author only on evidence

- Status: accepted
- Date: 2026-12-23

## Context

Sessions edit project docs with their own tools, straight on disk. Rove is not in the path of those writes, so it can only notice them afterwards.

## Decision

1. The daemon looks at the docs folders every 5 seconds, and before each of its own reads and writes of history. A changed file becomes a version.
2. A version is the whole text, stored once per content hash in `<folder>/.history/<hash>.md`, with one `index.json`. Documents are small, a whole file cannot be damaged by a missing link in a chain, and a person can read it without Rove. Git was not used: it would put a repository inside a folder agents write to, and its limits are harder to hold.
3. A session is named as the author only when exactly one session's history has a tool call that names the document and carries text that changed. A call made before the previous version counts only when its result says it succeeded and came after the change: a call can wait for approval while the document is saved again. A call that failed, or an earlier one whose end is not known, names nobody and keeps anybody else from being named. A call the person turned down does not count. A shell command counts only when it writes to that file. No match, or two matches, is "unknown". Time alone never names anybody. The look is repeated a few times, because engines write their history late.
4. A document is followed across a rename by its inode, then by identical text. History belongs to that record, not to the name.
5. `doc.changes` compares any two versions and returns the changed paragraphs with their heading and lines, next to a patch. `onDocChange` tells code in the daemon about each new version.
6. A file changed less than a second before the look is read again at the next one: two writes in one clock tick can leave the same time and size.
7. Edits a minute apart merge only when their author is known, because merging drops the earlier text. Over the limit of a document, the version that was replaced soonest goes first, so a burst of saves cannot push out a text that stood for days. Over the limit of a project, the oldest versions go.
8. A restore never destroys what history has no copy of: the file is copied to the documents' trash first, and the restore answers with its path.
9. Trouble with history never blocks a document operation. It is logged, and the document is saved.
10. A damaged index is set aside as `index.broken-*.json` and a new one starts. The documents themselves are never touched by history except by a restore.
