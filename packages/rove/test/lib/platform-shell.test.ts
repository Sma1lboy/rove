import {
  resolveLoginShell,
  resolveSessionShell,
  toPosixPath,
} from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { describe, expect, test } from "vitest"

const GIT_BASH = "C:\\Program Files\\Git\\bin\\bash.exe"

const diskWith = (...present: string[]) => {
  const set = new Set(present)
  return (path: string) => set.has(path)
}
const EMPTY_DISK = diskWith()

describe("resolveLoginShell", () => {
  test("POSIX keeps $SHELL, and each call site keeps its own historical fallback", () => {
    const env = { SHELL: "/usr/local/bin/fish" }
    expect(resolveLoginShell({ platform: "darwin", env })).toBe("/usr/local/bin/fish")
    const posix = diskWith("/bin/zsh", "/bin/bash", "/bin/sh")
    expect(resolveLoginShell({ platform: "darwin", env: {}, fallback: "/bin/zsh", exists: posix })).toBe("/bin/zsh")
    expect(resolveLoginShell({ platform: "linux", env: {}, exists: posix })).toBe("/bin/bash")
  })

  test("a hosted session without $SHELL lands in zsh when installed, else bash, from any process", () => {
    const posix = diskWith("/bin/zsh", "/bin/bash", "/bin/sh")
    expect(resolveSessionShell({ platform: "linux", env: {}, exists: posix })).toBe("/bin/zsh")
    expect(resolveSessionShell({ platform: "linux", env: {}, exists: diskWith("/bin/bash", "/bin/sh") })).toBe(
      "/bin/bash",
    )
  })

  test("the shell picked in Settings wins over $SHELL, and a missing one falls back to it", () => {
    const env = { SHELL: "/bin/zsh" }
    const exists = diskWith("/bin/zsh", "/bin/bash")
    expect(resolveSessionShell({ platform: "darwin", env, exists, configured: "/bin/bash" })).toBe("/bin/bash")
    expect(resolveSessionShell({ platform: "darwin", env, exists, configured: "/opt/gone/fish" })).toBe("/bin/zsh")
  })

  test("POSIX without $SHELL skips a fallback that is not installed", () => {
    expect(
      resolveLoginShell({ platform: "linux", env: {}, fallback: "/bin/zsh", exists: diskWith("/bin/bash", "/bin/sh") }),
    ).toBe("/bin/bash")
    expect(resolveLoginShell({ platform: "linux", env: {}, fallback: "/bin/zsh", exists: diskWith("/bin/sh") })).toBe(
      "/bin/sh",
    )
    expect(resolveLoginShell({ platform: "linux", env: { SHELL: "/bin/zsh" }, exists: EMPTY_DISK })).toBe("/bin/zsh")
  })

  test("Windows searches the other Git install roots", () => {
    const perUser = "C:\\Users\\dev\\AppData\\Local\\Programs\\Git\\bin\\bash.exe"
    const shell = resolveLoginShell({
      platform: "win32",
      env: { ProgramFiles: "C:\\Program Files", LOCALAPPDATA: "C:\\Users\\dev\\AppData\\Local" },
      exists: diskWith(perUser),
    })
    expect(shell).toBe(perUser)
  })

  test("Windows finds the bash of a Git in a folder of the person's choice, by PATH or by Scoop's variable", () => {
    const own = "D:\\tools\\Git\\bin\\bash.exe"
    const find = (env: Record<string, string>) => resolveLoginShell({ platform: "win32", env, exists: diskWith(own) })
    expect(find({ PATH: "C:\\Windows;D:\\tools\\Git\\cmd" })).toBe(own)
    expect(find({ GIT_INSTALL_ROOT: "D:\\tools\\Git" })).toBe(own)
  })

  test("Windows ignores an MSYS $SHELL the Windows process API cannot spawn", () => {
    const shell = resolveLoginShell({
      platform: "win32",
      env: { SHELL: "/usr/bin/bash", ProgramFiles: "C:\\Program Files" },
      exists: diskWith("/usr/bin/bash", GIT_BASH),
    })
    expect(shell).toBe(GIT_BASH)
  })

  test("Windows honours a $SHELL that CreateProcess really can launch", () => {
    const custom = "D:\\tools\\msys64\\usr\\bin\\bash.exe"
    const shell = resolveLoginShell({
      platform: "win32",
      env: { SHELL: custom, ProgramFiles: "C:\\Program Files" },
      exists: diskWith(custom, GIT_BASH),
    })
    expect(shell).toBe(custom)
  })

  test("Windows ignores a native $SHELL that cannot run the POSIX launch script", () => {
    const pwsh = "C:\\Program Files\\PowerShell\\7\\pwsh.exe"
    const shell = resolveLoginShell({
      platform: "win32",
      env: { SHELL: pwsh, ProgramFiles: "C:\\Program Files" },
      exists: diskWith(pwsh, GIT_BASH),
    })
    expect(shell).toBe(GIT_BASH)
  })

  test("Windows names the expected Git bash path when nothing is installed", () => {
    expect(resolveLoginShell({ platform: "win32", env: {}, exists: EMPTY_DISK })).toBe(GIT_BASH)
  })
})

describe("toPosixPath", () => {
  test("rewrites a Windows path to the MSYS form Git Bash reads", () => {
    expect(toPosixPath("C:\\Users\\dev\\.rove\\worktree-init\\ab12", "win32")).toBe(
      "/c/Users/dev/.rove/worktree-init/ab12",
    )
  })
})
