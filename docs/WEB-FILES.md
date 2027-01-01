# Find and open files

Open **Files** (the folder icon at the top right of a session's chat, or the view switcher on a phone) to browse a session's files, jump to one by name, or [search their text](WEB-FILES-SEARCH.md).

![The Open a file box with "retry" typed, listing retry.ts and retry.test.ts with the matching letters marked](assets/clients/web-files-open.png)

Press `ctrl+a` `g` (`cmd+p` in Rove Desktop on macOS), or the button beside the search box. Type part of the name and press `enter`.

| Type | What opens |
|---|---|
| nothing | Files you opened last, then files the session changed |
| `retry` or `chrg retry` | Names and paths that match; you may skip letters |
| `src/db.ts:42` or `src/db.ts:42:7` | The file at line 42, column 7 |
| `~/`, `/` or `../` | That folder; `enter` or `tab` goes in |

One wrong, missing, extra or swapped letter still finds the file, in a word of four letters or more. Paths pasted from a compiler, a diff or a `file://` link work as they are.

Files that Git ignores, such as `.env`, come last. Ignored files in `node_modules` and tool caches are left out.

A file outside the session opens too, if your account on that computer can read it.

## While a file is open

- **It follows the disk.** When an agent changes the file, you see the new version within a few seconds, or about 10 on another computer.
- **Select some code** to [comment on it](WEB-FILES-EDIT.md#comment-on-the-code) or quote it into the message box, with its path and line numbers.
- **Type** in a text file to [change it here](WEB-FILES-EDIT.md). On a phone, press **More** > **Edit** first.

Opening a file at a line shows its source. Open it again without a line for the preview. Tables, notebooks, diagrams and recordings [open as a page](BROWSER-PREVIEW.md).

## Limits

- Text over 64 MB is not shown.
- Over the relay, a recording stays as it was loaded. Press its name, then **Reload**, for the new one. On a phone, **More** > **Reload**.
- People you [share a session with](SHARING.md) cannot list, search, open or change files.

On a phone, use the **Files** view. In a bot's chat, press the folder button at the top.

## See also

- [Search text in files](WEB-FILES-SEARCH.md)
- [Edit a file](WEB-FILES-EDIT.md)
- [Project docs](WEB-DOCS.md)
