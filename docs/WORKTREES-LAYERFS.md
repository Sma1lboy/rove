# LayerFS sessions (experimental)

On Linux with Docker, `rove api add --workspace layerfs` mounts a [LayerFS](https://github.com/Ephemeral-AI-Lab/layerfs) sandbox container instead of a git worktree.

![LayerFS runs the engine inside a Docker sandbox container with manual checkpoints, then exports the sandbox branch back to the host git repo](assets/sessions/worktree-layerfs.svg)

Set `experimental.layerfs` in `state.json` to an env file defining `LAYERFS_CLI`, `LAYERFS_NODE`, `LAYERFS_HOME`, `LAYERFS_STORE_PATH`, and `LAYERFS_IMAGE`. Passwordless `sudo -n` is required (`LAYERFS_NEEDS_ROOT` otherwise). Build steps: [workspace-runner.md](design/workspace-runner.md#layerfs-backend-experimental).

The repo is imported into the LayerFS store once. A session still starts from its base as the host repo has it now: commits made after the import are copied into the sandbox's `.git` when the session is created.

Key differences from git worktrees:

- **Manual checkpoints:** engine hooks inside the container do not reach the daemon. Run `rove api checkpoint` yourself; close terminals first before `rewind` (`WORKSPACE_BUSY`).
- **Exporting commits:** run `rove api export-branch` to copy the sandbox branch to the host repo before pushing or landing.
- **Container environment:** the engine CLI and credentials must exist inside the container image.
- **No persistence across Docker restarts:** restarting Docker or the host ends the sandbox and drops uncommitted work (committed LayerFS state stays in the store).
