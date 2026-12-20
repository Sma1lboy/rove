# LayerFS sessions (experimental)

On Linux, `rove api add --workspace layerfs` mounts a [LayerFS](https://github.com/Ephemeral-AI-Lab/layerfs) 2 Branch at the session's path instead of cutting a git worktree. The mount is a FUSE filesystem owned by your user, so the engine, its terminals and git run on the host as in any other session. No Docker, no sudo.

Set `experimental.layerfs` in `state.json` to an env file that sets `LAYERFS_BIN` to the `layerfs` command of a LayerFS 2 build. `LAYERFS_STORE` names the Store (default `rove`), and any other line, such as `LAYERFS_ROOT`, is passed to every `layerfs` call. The command must sit in its build folder, next to the `layerfs-daemon` it starts, and the host needs `fusermount3`. Build steps: [workspace-runner.md](design/workspace-runner.md#building-it-on-linux).

The first LayerFS session of a repo imports a fresh `git clone` of it into the Store, so ignored files in your checkout stay out. A session still starts from its base as the host repo has it now: commits made after the import are fetched into the mount when the session is created.

Key differences from git worktrees:

- **Checkpoints are LayerFS Commits:** `rove api checkpoint` commits the mount; `rewind` mounts a new Branch forked at that Commit in the same path. Close the session's terminals before `rewind` (`WORKSPACE_BUSY`).
- **Everything in the folder is versioned:** LayerFS ignores `.gitignore`, so dependencies and build output written in the session are part of each checkpoint.
- **Exporting commits:** run `rove api export-branch` to fetch the session's git branch into the host repo before pushing or landing.
- **Uncommitted work does not survive a restart:** a reboot ends the mount and drops what was not checkpointed (committed LayerFS state stays in the Store).
- **macOS is refused:** LayerFS mounts there over local NFS, which its docs say breaks parallel builds, and on macOS 15.1 every `open()` in such a mount hangs.
