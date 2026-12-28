# When a sandbox closes

An unused cloud sandbox stops costing money by itself. How long your files stay depends on the provider.

![An unused Daytona sandbox stops after one hour and is deleted 24 hours later; an unused E2B sandbox closes after one hour with its files](assets/automation/sandbox-idle.svg)

| | Daytona | E2B |
|---|---|---|
| After an hour unused | Stops, keeps files 24 hours | Closes, files are gone |
| Then | Deleted | |
| E2B's own limit per sandbox | | 1 hour on Hobby, 24 hours on Pro |

## What counts as use

**Daytona:** an agent's turn counts, also during one long command. Being connected, waiting for your answer, or a command you started in a shell tab does not.

**E2B:** the hour starts again each time Rove connects or runs a command there.

**Daytona also stops a sandbox after an hour without contact from Rove, even in the middle of work.** That happens when your computer sleeps, goes offline or quits Rove. Push anything you cannot lose.

## Start a stopped Daytona sandbox

Press **Start sandbox** on its session, send the session a message, or run:

```bash
rove machine exec daytona-1a2b3c4d true
```

Programs that were running in it are gone. Looking at the session does not start it. While it is stopped you pay only for the disk.

## When its session goes

| The sandbox was opened | It closes when |
|---|---|
| With a session (`--sandbox`, or in the composer) | You delete or archive that session |
| On its own (`sandbox new`) | You delete its last session |

Other sessions in the sandbox lose their workspace when it closes.

If the provider refuses to close it, the Machines dialog marks it as possibly still running and still charging you. Close it there or in the provider's dashboard.

## See also

- [Cloud sandboxes](MACHINES-SANDBOX.md)
- [Daytona sizes and network](MACHINES-SANDBOX-DAYTONA.md)
