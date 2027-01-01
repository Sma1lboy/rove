# Roadmap

Where Rove is headed across four milestones, ordered from nearest to furthest. Status is **shipped**, **in progress**, or **planned** (not started, no promised date).

```mermaid
flowchart LR
  A["1. Web side panel<br/>in progress"] --> B["2. Distributed<br/>core shipped"]
  B --> C["3. Agent API<br/>planned"]
  B --> D["4. Cloud<br/>planned"]
  C --> D
```

## 1. Web side panel

**Status: in progress.**

A resizable panel beside the session terminal in `rove --web` for browsing dev servers, files, diffs, and session artifacts without losing scroll or page state.

**Shipped:**

- A session laid out in blocks: tabs you drag to another block or onto an edge to split it, with the layout remembered per session ([Blocks](WEB-BLOCKS.md)).
- **Files** and **Diff** views with inline line notes sent to the agent ([Diff review](REVIEW.md)).
- **Browser** view for HTTPS pages and local dev servers, plus inline previews for Markdown, HTML, SVG, images, and PDFs ([Browser](BROWSER.md)).
- Full-screen view switcher on phones.

**Missing:**

- Tracking in-frame navigation for cross-origin pages.
- Viewing sites that block iframes (`X-Frame-Options: DENY` or `frame-ancestors`), which would require a streamed headless browser.
- Handling redirects accurately during frame-ability checks.

## 2. Distributed

**Status: core shipped; remaining work in progress.**

Run sessions across multiple machines from one UI, phone, or agent while keeping code and engine logins on each machine.

**Shipped:**

- Machine registration, SSH diagnostics, NAT tunnels, native Windows support, and per-machine inbound policies ([Machines](MACHINES.md)).
- `--machine <alias>` and `--machine auto` across `rove api`, repo-id addressing, `--clone`, and remote `land` ([API](API.md)).
- Seamless remote terminals, files, and diffs in TUI and web, plus `--resident` headless daemons.
- Mobile and browser access via Tailscale or Cloudflare Access presets, per-device tokens, and password login ([Web](WEB.md), [iOS](IOS.md), [Android](ANDROID.md)).

**Missing:**

- Moving all session launch and delivery paths into the daemon.
- Matching `--machine auto` placement to hardware (GPU, cores, RAM) beyond load.
- An optional standalone hub node for headless CI dispatch.
- Harder remote auth (relay-restricted keys, Tailscale SSH checks, local socket peer checks).
- Leader election or failover across machines.
- App Store and Play Store distribution for mobile apps.

## 3. Agent API

**Status: planned (foundation shipped).**

One retry-safe contract shared by humans, agents, CI, and issue trackers.

**Shipped:**

- Unified verb registry across CLI, daemon socket, and web bridge (`ROVE_API_VERSION`).
- Delivery reports, prechecks, and decision gates for unattended runs ([Routines](ROUTINES.md), [API](API.md)).

**Missing:**

- Resumable, sequenced event stream beyond `watch`.
- Idempotency keys for `add`, `send`, and `land`.
- Machine-qualified `machine:taskId` addresses for cross-machine parent reporting.
- Per-engine monetary cost tracking alongside token counts.

## 4. Cloud

**Status: planned (not started).**

Hosted Rove daemons and engines so individuals and teams can run sessions without managing their own hardware.

**Ready foundations:**

- Resident daemons, remote bridge auth, repo-id dispatch, `--clone`, and local-only engine credentials.

**Missing:**

- Accounts, teams, and per-user permission boundaries on daemons and bridge tokens.
- Automated machine provisioning, lifecycle, and billing.
- Outbound-dialing workers for ephemeral cloud machines behind NAT.
- Team engine login and spend management.
- Lightweight copy-on-write workspaces in place of full git worktrees.

## Not scheduled

- Automatic per-turn checkpoints in UI (daemon verbs `checkpoint-save`, `checkpoint-rewind`, `checkpoint-list` exist).
- Automatic judging for multi-engine races (`add --agents` and `collect --group` exist).
- Replacing experimental `rove add --remote` with Machines.

## See also

- [Concepts](CONCEPTS.md)
- [Machines](MACHINES.md)
- [API reference](API.md)
