# Document history

See who changed a [project document](WEB-DOCS.md) and when, and go back to an earlier version.

![History of a project document: one version by a session opened to show its changed lines, one marked Not sure who, and the version you created](assets/clients/web-docs-history.png)

1. Open the document and press **History**, next to **View** and **Edit**.
2. Open a version to see the lines it changed.
3. Press **Restore this version**.

Restoring writes that text back as a new version, so nothing is lost, and **Undo** returns to what you had.

## Who made a version

A session is named only when its own record shows the change. An edit from another program or a shell script says **Not sure who**.

Your edits less than a minute apart count as one version. So do one session's.

## Deleted documents

They are under **Deleted documents** at the end of the list, and come back with their history. A renamed document keeps its history too.

## Limits

- The last 200 versions of a document are kept.
- A workspace keeps 5,000 versions or 256 MB, then loses the oldest.
- A replaced file over 4 MB, or not UTF-8, has no copy here and no **Undo**. Rove moves it to `.trash` in the documents' folder and shows the path.

## See also

- [Project docs](WEB-DOCS.md)
- [Checkpoints](WORKTREES-CHECKPOINTS.md): the same for a session's code
