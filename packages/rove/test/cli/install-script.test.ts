import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterEach, describe, expect, it } from "vitest"

const INSTALL_SCRIPT = resolve(__dirname, "../../../../scripts/install.sh")

const FAKE_BUN = `#!/bin/sh
case "$1" in
  --version) echo 1.4.0 ;;
  install) mkdir -p "$HOME/.bun/bin" "$HOME/.bun/install/global" && printf '#!/bin/sh\\necho rove 9.9.9\\n' > "$HOME/.bun/bin/rove" && chmod +x "$HOME/.bun/bin/rove" ;;
  pm) [ -d "$HOME/.bun/install/global" ] || exit 1; echo "$HOME/.bun/bin" ;;
esac
`

describe("scripts/install.sh", () => {
  let root = ""
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true })
  })

  it("finds rove in Bun's global bin when Bun itself lives elsewhere (Homebrew, npm)", () => {
    root = mkdtempSync(join(tmpdir(), "rove-install-sh-"))
    const brewBin = join(root, "opt", "bin")
    const home = join(root, "home")
    mkdirSync(brewBin, { recursive: true })
    mkdirSync(home)
    writeFileSync(join(brewBin, "bun"), FAKE_BUN)
    chmodSync(join(brewBin, "bun"), 0o755)

    const run = spawnSync("sh", [INSTALL_SCRIPT, "next"], {
      encoding: "utf8",
      env: { HOME: home, PATH: `${brewBin}:/usr/bin:/bin`, SHELL: "/bin/zsh" },
    })
    const out = run.stdout + run.stderr

    expect(out).not.toContain("no rove binary landed")
    expect(run.status).toBe(0)
    expect(out).toContain("rove 9.9.9")
    expect(out).toContain(`export PATH="${join(home, ".bun", "bin")}:$PATH"`)
  })
})
