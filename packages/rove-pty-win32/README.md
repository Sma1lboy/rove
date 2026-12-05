# @sma1lboy/rove-pty-win32

An empty package that depends on `node-pty`, marked `"os": ["win32"]`.

`@sma1lboy/rove` lists it in `optionalDependencies`. On Windows, npm and bun install it and hoist `node-pty` next to Rove, where Rove's PTY host finds it. On macOS and Linux they skip it along with `node-pty`, which saves about 60 MB of Windows prebuilds that those systems never load.

The version follows `node-pty`. It is republished only when `node-pty` is upgraded, by a manually run workflow; see `docs/RELEASING.md` in the Rove repo.
