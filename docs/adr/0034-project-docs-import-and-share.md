# ADR 0034 — Project docs are imported as copies and shared as script-free pages

- Status: accepted
- Date: 2026-12-23

## Decision

1. Import copies. The document and the file it came from do not follow each other afterwards. The version that came in records the path, branch and commit.
2. A document remembers its last file. Inside a worktree it remembers the relative path, so another session writes to its own worktree and not to one that may be gone.
3. Writing a copy out takes the hashes of the document and of the target as they were shown. If either differs, nothing is written. There is no `rove api` verb for it, because writing into a repository is the person's step.
4. Paths are not limited to the worktree: this is the owner's own computer. For a computer paired through the relay, `doc.import`, `doc.exportPreview` and `doc.export` count as `terminals`, since a free path reads or writes any file, and `doc.share` counts as `land`, like `publish`. Guests have none of them.
5. The daemon renders the shared page with `Bun.markdown`. Raw HTML becomes text, links other than http, https, mailto and anchors lose their target, and pictures that are not on the web are left out. The preview is that same page in a frame with every sandbox restriction on.
6. Sharing takes the hash of the text that was shown, for the same reason as 3. The page's slug is kept with the document's history, not with a session and file name, so the link survives a rename and another session publishing. It is stored before the page is sent, so a lost reply is retried on the same link. A new document that takes a deleted one's name gets a link of its own.
7. `page-publish` refuses a file that is shared as a document (`PAGE_IS_DOC`): it would send the raw text to that link without the preview. Notes from readers tell the session to edit the document, and the owner publishes.
