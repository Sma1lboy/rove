# Limit what other machines may do

Every computer you connect may run any `rove api` command on this one. Turn off what you do not want, on the machine you want to protect.

![A create command from another machine is allowed and runs, a land command is refused with INBOUND_DENIED](assets/automation/machines-run.svg)

```bash
rove machine inbound              # what is allowed now
rove machine inbound deny land    # refuse land and publish
rove machine inbound allow land   # allow it again
```

| Deny | Other machines can no longer |
|---|---|
| `land` | Merge or publish a session's work |
| `terminals` | Open terminals, or write files outside a worktree |
| `read` | Read files, sessions and their output |
| `credentials` | Change this machine's GitHub sign-in |
| `create`, `drive`, `edit`, `lifecycle` and others | Run that [group of commands](API.md) |

A refused call returns `INBOUND_DENIED`, or `MACHINE_INBOUND_DENIED` from a computer paired through the relay. Your own commands on this machine are never limited.

## Stop them from running commands here

**Denying `terminals` alone is not enough.** Another machine could still start a session with a command of its choice, tell an agent to run one, or add a routine with a script. Deny these too:

```bash
for class in terminals create drive edit workitems routine land; do
  rove machine inbound deny $class
done
```

## What this cannot stop

A computer with SSH access has a shell here, and can read and change files without Rove. This policy limits what it does through Rove. To shut it out, remove its SSH key.

For a computer [paired through the relay](MACHINES-RELAY-ACCESS.md), which has no shell, the policy covers every request.

## What `terminals` closes

- Terminals, `rove machine exec` and pages on this machine's ports, for computers paired through the relay.
- Writing files outside a session's worktree, and reading or writing Git folders, for every other machine.
- Files sent by path, such as `--prompt-file`, unless they are in the session's worktree.
- `integrate --check`, because it runs a command.
- Adopting or removing worktrees of workspaces that are not in your sidebar.

**Reading stays open.** Other machines can still read any file your account can read, keys and passwords in your home folder included. Deny `read` to stop that.

## After an update

Restart the daemon on this machine with `rove daemon restart`. A computer that connects over SSH needs the update too, because it is the one that says a request came from another machine.

## See also

- [What a paired computer can do](MACHINES-RELAY-ACCESS.md)
- [Run work on a machine](MACHINES-RUN.md)
