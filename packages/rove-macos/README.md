# Rove for macOS (trial)

A Mac app for the Rove sessions on this machine, written in Swift with AppKit. It has no web view and no Electron: the
session list reads the daemon's socket, and the terminal is libghostty reading the PTY host's socket.

It is a trial next to [Rove Desktop](../rove-desktop/README.md), not a replacement. It does one path: find the session
that needs you, read it, answer it, start another. Diffs, the inbox, mods, settings and sessions on other machines are
still only in Rove Desktop, the TUI and the web app.

## Build and run

Needs Xcode 16 or later and macOS 14 or later.

```bash
scripts/build.sh                       # dist/Rove.app, signed ad hoc
scripts/sandbox.sh rove api list       # this checkout's CLI on a throwaway home (/tmp/rove-macos-sandbox)
scripts/sandbox.sh app                 # the app on that same home
scripts/sandbox.sh stop                # end that home's daemon and PTY host
swift test --cache-path .build/spm-cache
```

Opening `dist/Rove.app` from Finder uses your real `~/.rove`. `scripts/sandbox.sh app` never does. It also opens the
window behind the others and writes notifications to stderr.

Start it with `open` from a shell only when that shell's `TMPDIR` is on the system disk, or pass
`--env TMPDIR=$(getconf DARWIN_USER_TEMP_DIR)`. With `TMPDIR` on an external disk the app stopped at launch, writing
Ghostty's config file there, and no window came up. A start from Finder uses the system folder.

Objects go to `.build`, the app to `dist`. Nothing is written to DerivedData.

## Where the protocol comes from

There is no Swift copy of a schema to keep in step, only the fields this app reads. When one of these changes, change
the Swift file beside it.

| Swift | Follows |
| --- | --- |
| `RoveKit/RuntimePaths` | `rove-daemon/src/daemon/infra/paths.ts` |
| `RoveKit/FramedSocket` | one JSON object per line: `rove-daemon/src/daemon/contracts/protocol.ts` |
| `RoveKit/DaemonStore` | channels in `contracts/channels.ts`, deltas in `tasks/task-delta.ts`, verbs from `rove api schema` |
| `RoveKit/PtyLink` | `rove-daemon/src/daemon/pty/pty-server-verbs.ts` |
| `RoveKit/Session`, `SessionList` | row labels in `rove-client` `tree-labels.ts`, groups and order in `rove-web` `rail.ts` |
| `Rove/Theme` | colours read from `rove-core/src/theme/claude.json`, dots from `rove-core` `status-dots.ts` |
| `Rove/MainMenu` | chords in `rove-client` `mac-desktop-keys.ts` |

`RoveKit/iOS` holds links to the phone app's row model and search scoring, so both apps rank a search the same way.

Two rules the PTY host does not enforce for a client:

- `pty.open` on a key it does not run starts a shell there. `PtyLink` lists the sessions first and opens with
  `pty.openChecked`, so looking at a dead session never starts a process.
- The host answers a terminal's colour and device queries itself. `PtyLink` drops Ghostty's own answers, which would
  otherwise arrive at the shell as typed text.

## Words

Copy lives in `Resources/<language>.lproj/Localizable.strings`. The tests fail when the two languages have different
keys, or when code asks for a key that neither has.
