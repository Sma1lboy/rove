# Start a session

Click **New session** in the sidebar, pick a folder and an engine, type what you want done, and click the arrow.

![The New session page in the web client with a folder and Worktree picked, a prompt typed, and the engine menu open](assets/clients/web-new-session.png)

## Pick where it works

| Button | What it does |
|---|---|
| **Choose folder** | A saved workspace, any folder, or no folder (the session gets an [empty one of its own](CONCEPTS.md#ungrouped-sessions-and-status)) |
| **Worktree** | On: a new branch in its own copy. Off: your current checkout |
| Branch name | The branch the new one starts from |
| Engine | The agent that runs, its model and reasoning effort, and **Compare engines** |
| **Advanced** (the sliders) | Machine and start time |

- To work on several repositories, Shift-click them in the folder menu.
- In **Open folder**, click a folder marked `git` to use it. Its arrow, or the → key, looks inside. The first row, `.`, uses the folder you are in, and `..` goes to its parent; typing `.` or `..` in the box means the same. Once you are inside a folder, Enter uses it.
- To clone one, paste a GitHub URL or `owner/repo` into the folder menu.
- Paste or drop images and PDFs into the message.
- Leave before sending and the page is as you left it when you come back: the text, the attachments, and the folder and branch you picked. An empty one starts on **Choose folder** again.

## While it starts

Your click opens the session's chat at once. The line above the box says what is going on: **Getting its folder ready**, then **Starting Claude**. Go on typing if you like: what you send goes out after the first message, in order.

## Try several engines on one prompt

Choose **Compare engines** in the engine menu and pick two or more, each with its own model and effort. Each gets its own worktree and spends its own quota. When they finish, open **Compare** on their row, and read the replies, diffs, PR checks and [review verdicts](VERIFY.md) side by side.

Click **Land this one** to merge the winner and archive the rest in one confirmation. The rest are archived only after the merge succeeds, and their worktrees and branches stay, uncommitted changes included. An attempt that owns a sandbox is not archived, because that would close the sandbox. **Keep this one** marks a winner without merging it and archives the rest at once, with **Undo**. It asks first when one of them is still working or owns a sandbox.

When the attempts run on another machine, the button is **Push & open PR**: that machine pushes the branch and opens the pull request, and the other attempts stay. While the machine is offline, Compare names it and shows only what it had already read.

## Start from another session

Right-click a session:

| Menu item | What starts |
|---|---|
| **New session** | A child session in the same folder |
| **Fork into a new worktree** | One to five attempts from a branch you pick |
| **Continue in another engine…** | A different engine, with a draft of the conversation so far |

Read the handoff draft before you send it. It holds recent output, so remove anything secret.

## If it does not start

Your message stays in the session's chat, with the reason under it. Fix the problem and press **Send again**. **Edit** takes the message back to New session, with its files. If the engine itself would not start, the message is in the box below, under the reason and its buttons.

A reload while the session starts comes back to the same chat. If you closed the page instead, the message comes back on New session, or in the session if it already existed.

With **Compare engines**, the message goes back to New session when none of them started.

## Open the page with a prompt filled in

```text
http://127.0.0.1:7878/?prompt=fix+the+flaky+test&repo=/path/to/repo
```

This fills the box and starts nothing.

## See also

- [Pick an engine](ENGINES-PICKING.md)
- [Worktrees](WORKTREES.md)
- [Run work on a machine](MACHINES-RUN.md)
