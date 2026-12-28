# Install and startup

Fixes for missing or outdated Bun runtimes and startup rendering issues.

## `rove: command not found` right after installing

The `curl` installer writes Rove's directory to your shell's config, which only new terminals read. Open a new one, or run the line the installer printed last:

```bash
export PATH="$HOME/.bun/bin:$PATH"
```

In fish, that line is `set -gx PATH "$HOME/.bun/bin" $PATH`.

If new terminals do not find it either, the installer could not write that file and named it: add the line there yourself.

## `rove` exits with "no Bun was found" (or `env: bun: No such file or directory`)

Rove runs on [Bun](https://bun.sh) ≥ 1.3.11. First launch offers to install Bun unless running without a TTY, in CI (`CI=true`), or with `ROVE_NO_BUN_BOOTSTRAP=1`.

Install Bun:

```bash
curl -fsSL https://bun.sh/install | bash        # macOS / Linux / WSL
powershell -c "irm bun.sh/install.ps1 | iex"    # Windows
npm install -g bun                              # any platform
```

Rove looks in `PATH`, `$BUN_INSTALL/bin`, `~/.bun/bin`, and last in the `bun` package npm installed globally beside Rove. If Bun lives anywhere else, export `ROVE_BUN=/path/to/bun` in your shell profile. On older installs that print `env: bun: No such file or directory`, run `rove update`.

## `rove` exits with "this machine's Bun is too old"

Rove requires Bun ≥ 1.3.11 for PTY support. Upgrade Bun with your package manager:

```bash
bun upgrade                 # ~/.bun install
brew upgrade bun            # Homebrew
npm install -g bun@latest   # npm global
```

You can also point to a newer binary with `ROVE_BUN=/path/to/bun`. `ROVE_SKIP_BUN_CHECK=1` bypasses the check only to reach `rove doctor` or `rove update` (terminals will remain blank).

## Rove will not start, or the screen is garbled, on an Apple silicon Mac or 64-bit Intel Linux

On macOS arm64 and Linux x64, Rove uses a custom OpenTUI build for lower SSH bandwidth and does not install the stock library next to it. Install the stock library for your platform (`@opentui/core-darwin-arm64` or `@opentui/core-linux-x64`, at the version before `-rove` in `npm ls -g --all @sma1lboy/opentui-rove-darwin-arm64`, or the `linux-x64` one) and test with it:

```bash
npm install -g @opentui/core-darwin-arm64@0.8.4
ROVE_STOCK_OPENTUI=1 rove
```

If that fixes it, file a bug with your terminal app and version.
