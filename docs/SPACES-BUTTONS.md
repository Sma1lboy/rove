# Buttons that start work

A button on a [space](SPACES.md) can set a session to work, such as **Release** on a release board. Ask for it:

> Add a release button that asks for the version.

![Rove asking before it runs Release: the version, the whole prompt, and Cancel and Run buttons above the release board](assets/clients/space-ask.png)

You press, and the session starts in its own [worktree and branch](CONCEPTS.md#worktree-and-branch), not in your folder and not on `main`.

**Once a link lets others change the space, Rove shows you the values and the whole prompt first.** Someone else's text may have pressed the button. That stays so after you stop the link.

**Don't ask again for this button** turns the question off. People with that link can then press it without asking you, too. A button that takes free text always asks.

## Write the job

What the button tells the agent is in the space's `rove-mod.toml`, not in the page:

```toml
[[spaces.jobs]]
id = "release"
label = "Release"
repo = "/Users/me/app"   # the workspace it works in
session = "own"          # one session for this space; "new" starts another each time
prompt = """
Release version {version} of this repository. You are in a worktree of your own, not on main.
Start from the latest main: git fetch origin, then git switch -c release-{version} origin/main.
Follow RELEASING.md and stop if a check fails."""
params.version = { type = "text", pattern = "[0-9.]+", label = "Version" }
```

The worktree starts from the commit your folder is on, without your uncommitted changes. That is why this prompt fetches `main` first. With `session = "own"`, the next press goes to the same session and worktree.

Only checked values go into the prompt, where it says `{like this}`. None may be left out:

| `type` | Takes |
|---|---|
| `text` | A value that fits `pattern`; without one, up to 2,000 characters |
| `number` | A number, between `min` and `max` if set |
| `choice` | One of `options` |
| `session` | A session the space can see |

## Call it from the page

`rove.run("release", { version: "1.2.0" })` answers with a `state`:

| `state` | Meaning |
|---|---|
| `started` | The session is at work |
| `waiting` | A guest pressed it, and it is in your Inbox |
| `declined` | Nothing started |

`rove.runs.on(fn)` gives the newest runs and calls again when one becomes `done`, `failed` or `declined`.

## See also

- [Share a space](SPACES-SHARE.md)
- [Write a space by hand](SPACES-WRITE.md)
