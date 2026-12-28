import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const INSTALL_SCRIPT = resolve(__dirname, "../../../../scripts/install.sh")

const FAKE_BUN = `#!/bin/sh
case "$1" in
  --version) echo 1.4.0 ;;
  install) mkdir -p "$HOME/.bun/bin" "$HOME/.bun/install/global" && printf '#!/bin/sh\\necho rove 9.9.9\\n' > "$HOME/.bun/bin/rove" && chmod +x "$HOME/.bun/bin/rove" ;;
  pm) [ -d "$HOME/.bun/install/global" ] || exit 1; echo "$HOME/.bun/bin" ;;
esac
`

const LINE = 'export PATH="$HOME/.bun/bin:$PATH"'
const BARE_PATH = "/usr/bin:/bin"

describe.skipIf(process.platform === "win32")("scripts/install.sh", () => {
  let root = ""
  let home = ""
  let brewBin = ""

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "rove-install-sh-"))
    brewBin = join(root, "opt", "bin")
    home = join(root, "home")
    mkdirSync(brewBin, { recursive: true })
    mkdirSync(home)
    executable("bun", FAKE_BUN)
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  function executable(name: string, body: string): void {
    writeFileSync(join(brewBin, name), body)
    chmodSync(join(brewBin, name), 0o755)
  }

  function install(shell: string, os: "Darwin" | "Linux", env: Record<string, string> = {}) {
    executable("uname", `#!/bin/sh\necho ${os}\n`)
    const run = spawnSync("sh", [INSTALL_SCRIPT, "next"], {
      encoding: "utf8",
      env: { HOME: home, PATH: `${brewBin}:${BARE_PATH}`, SHELL: shell, ...env },
    })
    const out = run.stdout + run.stderr
    expect(out).toContain("rove 9.9.9")
    expect(run.status).toBe(0)
    return { out, last: run.stdout.trimEnd().split("\n").at(-1) }
  }

  const rc = (name: string) => join(home, name)
  const read = (name: string) => readFileSync(rc(name), "utf8")
  const times = (name: string) => read(name).split(LINE).length - 1
  const seed = (name: string, text: string) => {
    mkdirSync(dirname(rc(name)), { recursive: true })
    writeFileSync(rc(name), text)
  }

  it("makes the .zshrc a new Mac does not have, and ends with the line for this terminal", () => {
    const { out, last } = install("/bin/zsh", "Darwin")
    expect(read(".zshrc")).toContain(LINE)
    expect(out).toContain("in ~/.zshrc")
    expect(last).toBe(LINE)

    const terminal = spawnSync("sh", ["-c", `${last}\nrove`], {
      encoding: "utf8",
      env: { HOME: home, PATH: BARE_PATH },
    })
    expect(terminal.stdout).toBe("rove 9.9.9\n")
  })

  it("writes the line once however often it runs, and keeps what the file had", () => {
    seed(".zshrc", "alias g=git")
    install("/bin/zsh", "Darwin")
    const { out, last } = install("/bin/zsh", "Darwin")
    expect(read(".zshrc")).toMatch(/^alias g=git\n/)
    expect(times(".zshrc")).toBe(1)
    expect(out).toContain("~/.zshrc already puts Rove on your PATH")
    expect(last).toBe(LINE)
  })

  it("leaves the line Bun's own installer writes, but not one that is commented out", () => {
    const bun = 'export BUN_INSTALL="$HOME/.bun"\nexport PATH="$BUN_INSTALL/bin:$PATH"\n'
    seed(".zshrc", bun)
    install("/bin/zsh", "Darwin")
    expect(read(".zshrc")).toBe(bun)

    seed(".zshrc", `# ${LINE}\n`)
    install("/bin/zsh", "Darwin")
    expect(read(".zshrc").split("\n")).toContain(LINE)
  })

  it("writes bash's login file on a Mac without hiding the one that is there", () => {
    seed(".profile", "umask 022\n")
    install("/bin/bash", "Darwin")
    expect(times(".profile")).toBe(1)
    expect(existsSync(rc(".bash_profile"))).toBe(false)
  })

  it.each([
    ["sources .bashrc", ". ~/.bashrc\n", 0],
    ["does not", "umask 022\n", 1],
  ])("writes .bashrc on Linux, and the login file too when it %s", (_name, profile, expected) => {
    seed(".profile", profile)
    install("/bin/bash", "Linux")
    expect(times(".bashrc")).toBe(1)
    expect(times(".profile")).toBe(expected)
  })

  it("covers bash when SHELL is not set on Linux", () => {
    install("", "Linux")
    expect(times(".bashrc")).toBe(1)
    expect(times(".bash_profile")).toBe(1)
  })

  it("speaks fish in fish's own config", () => {
    const { last } = install("/usr/bin/fish", "Linux")
    expect(last).toBe('set -gx PATH "$HOME/.bun/bin" $PATH')
    expect(read(".config/fish/config.fish").split("\n")).toContain(last)
  })

  it("says which file it could not write instead of claiming it did", () => {
    mkdirSync(rc(".zshrc"))
    const { out, last } = install("/bin/zsh", "Darwin")
    expect(out).toContain("Could not write to ~/.zshrc")
    expect(out).not.toContain("New terminals will find")
    expect(last).toBe(LINE)
  })

  it("touches no file for a shell it does not know, or when rove is already found", () => {
    expect(install("/usr/bin/nu", "Linux").last).toContain(LINE)
    install("/bin/zsh", "Darwin", { PATH: `${brewBin}:${home}/.bun/bin:${BARE_PATH}` })
    for (const name of [".zshrc", ".profile", ".bashrc", ".bash_profile"]) expect(existsSync(rc(name))).toBe(false)
  })
})
