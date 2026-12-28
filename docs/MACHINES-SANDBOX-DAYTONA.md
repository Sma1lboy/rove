# Daytona sizes and network

Pick how big a Daytona sandbox is, and see what it can reach. New ones are **medium**.

![Daytona sandbox sizes small, medium and large with their CPU, memory and disk, and the free tier limits for the whole account](assets/automation/sandbox-sizes.svg)

Change the size in **Connectors → Daytona**, or per sandbox:

```bash
rove machine sandbox new daytona --size large
rove api add --sandbox daytona --sandbox-size large --repo sma1lboy/rove --prompt "run the full test suite"
```

| Size | vCPU | RAM | Disk |
|---|---|---|---|
| `small` | 1 | 1 GB | 3 GB |
| `medium` | 2 | 4 GB | 8 GB |
| `large` | 4 | 8 GB | 10 GB |

Daytona's free tier allows 10 vCPU, 10 GB RAM and 30 GB disk for the whole account. A stopped sandbox still counts toward the disk. A sandbox that does not fit fails at once with Daytona's message.

## Network

By default a Daytona sandbox reaches only some hosts, among them:

- `registry.npmjs.org`, `bun.sh`
- `github.com`, `api.github.com`
- `api.anthropic.com`, `api.openai.com`, `openrouter.ai`, `api.deepseek.com`

Most other sites, such as `www.google.com`, are blocked. Downloads from elsewhere, for example browser binaries, may fail; the error names the step.

## What is installed

Node, npm, Bun, git and Rove. `/tmp` cannot run programs there, so Rove points `TMPDIR` to `~/.rove/tmp`.

## See also

- [Cloud sandboxes](MACHINES-SANDBOX.md)
- [When a sandbox closes](MACHINES-SANDBOX-IDLE.md)
