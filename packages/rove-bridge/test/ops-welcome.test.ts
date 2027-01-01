import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { welcomeDeps, welcomeOps } from "../src/ops/machines/welcome.ts"
import { fakeApi } from "./task-ops-harness.ts"

const real = { ...welcomeDeps }
beforeEach(() => {
  welcomeDeps.cwd = () => "/work/app"
  welcomeDeps.gitReady = () => true
  welcomeDeps.engines = async () => ({ usable: ["codex", "claude"], signedOut: [] })
  welcomeDeps.repoOf = (dir) => (dir === "/work/app" ? "/work/app" : null)
  welcomeDeps.branchOf = () => "feat/x"
  welcomeDeps.preferredEngine = () => "claude"
  welcomeDeps.savedRepos = () => []
})
afterEach(() => Object.assign(welcomeDeps, real))

const probe = () => welcomeOps["welcome.env"]?.run({}, { api: fakeApi().api }) as Promise<Record<string, unknown>>

describe("welcome.env", () => {
  test("offers a quick start on the cwd's repo with its branch and the preferred ready engine", async () => {
    expect(await probe()).toEqual({
      engines: [
        { id: "codex", name: "Codex" },
        { id: "claude", name: "Claude" },
      ],
      signedOut: [],
      git: true,
      missing: [],
      start: { repo: "/work/app", label: "app", baseRef: "feat/x", engine: "claude" },
      project: "/work/app",
    })
  })

  test("no quick start outside a repo, from a deleted directory, without git, or without a usable engine", async () => {
    welcomeDeps.repoOf = () => null
    expect((await probe()).start).toBeNull()
    welcomeDeps.repoOf = () => "/work/app"
    welcomeDeps.cwd = () => null
    expect(await probe()).toMatchObject({ git: true, start: null })
    welcomeDeps.gitReady = () => false
    expect(await probe()).toMatchObject({ git: false, start: null })
    welcomeDeps.gitReady = () => true
    welcomeDeps.engines = async () => ({ usable: [], signedOut: ["claude"] })
    expect(await probe()).toMatchObject({ engines: [], signedOut: [{ id: "claude" }], start: null })
  })

  test("a new Mac's git stub shows as Apple's tools to install, and only the press asks Apple for them", async () => {
    const ran: string[] = []
    welcomeDeps.gitReady = () => false
    welcomeDeps.appleGitMissing = () => true
    welcomeDeps.sleep = async () => {}
    welcomeDeps.run = async (command, args) => {
      ran.push([command, ...args].join(" "))
      return 0
    }
    expect(await probe()).toMatchObject({ git: false, appleGit: true, start: null })
    expect(ran).toEqual([])
    await welcomeOps["welcome.installAppleTools"]?.run({}, { api: fakeApi().api })
    expect(ran[0]).toBe("/usr/bin/xcode-select --install")
    expect(ran[1]).toContain("/usr/bin/open")
  })

  test("what is missing says what waits for it: on Windows git and Node.js come before any agent", async () => {
    welcomeDeps.gitReady = () => false
    welcomeDeps.nodeReady = () => false
    const missing = () => welcomeOps["welcome.missing"]?.run({}, { api: fakeApi().api }) as Promise<unknown>
    const on = (platform: NodeJS.Platform, command: string) =>
      Object.assign(welcomeDeps, { platform, gitInstall: () => ({ command }) })
    on("linux", "sudo apk add git")
    welcomeDeps.installsAlone = async () => true
    expect(await missing()).toEqual({
      missing: [{ id: "git", needs: "worktrees", how: "install", command: "sudo apk add git" }],
    })
    on("darwin", "xcode-select --install")
    expect(await missing()).toMatchObject({ missing: [{ id: "git", needs: "worktrees", how: "window" }] })
    on("win32", "winget install git")
    expect(await missing()).toMatchObject({
      missing: [
        { id: "git", needs: "agents", how: "install" },
        { id: "node", needs: "agents", how: "install" },
      ],
    })
    welcomeDeps.gitReady = () => true
    welcomeDeps.nodeReady = () => true
    expect(await missing()).toEqual({ missing: [] })
  })

  const install = (api = fakeApi().api, progress?: (line: string) => void) =>
    welcomeOps["welcome.install"]?.run({ id: "git" }, { api, ...(progress ? { progress } : {}) })
  const linux = (alone: boolean) =>
    Object.assign(welcomeDeps, {
      platform: "linux",
      gitReady: () => false,
      gitInstall: () => ({ command: "sudo apk add git" }),
      installsAlone: async () => alone,
    })

  test("where no password is needed one press installs git; a page opened meanwhile sees it run and hears it", async () => {
    linux(true)
    const ran: string[] = []
    const gate = Promise.withResolvers<void>()
    const begun = Promise.withResolvers<void>()
    welcomeDeps.runInstaller = async (command, onLine) => {
      ran.push(command)
      onLine("Fetching")
      begun.resolve()
      await gate.promise
      welcomeDeps.gitReady = () => true
    }
    const first = install()
    await begun.promise
    expect((await probe()).missing).toMatchObject([{ id: "git", running: true }])
    const heard: string[] = []
    const second = install(undefined, (line) => heard.push(line))
    gate.resolve()
    expect(await Promise.all([first, second])).toEqual([{ installed: true }, { installed: true }])
    expect(heard).toEqual(["Fetching"])
    expect(ran).toEqual(["sudo apk add git"])
    expect((await probe()).missing).toEqual([])
  })

  test("where a password is needed the press opens a terminal tab with Rove's own command", async () => {
    linux(false)
    const { api, calls } = fakeApi({ "task.openDir": { taskId: "T1" } })
    expect(await install(api)).toEqual({ installed: false, taskId: "T1" })
    expect(calls).toMatchObject([
      { rpc: "task.openDir", payload: { shell: true, noProject: true } },
      { verb: "tab-new", argv: expect.arrayContaining(["--task-id=T1", "--type=sudo apk add git"]) },
    ])
  })

  test("a Windows download that fails says why and gives the command to run by hand", async () => {
    Object.assign(welcomeDeps, {
      platform: "win32",
      gitReady: () => false,
      gitInstall: () => ({ command: "winget install git" }),
      installWindowsTool: async () => {
        throw new Error("Could not download Git for Windows")
      },
    })
    await expect(install()).rejects.toMatchObject({
      code: "INSTALL_FAILED",
      message: "Could not download Git for Windows",
      detail: { command: "winget install git" },
    })
  })

  test("a system Rove must not change is refused, and the command is never taken from the page", async () => {
    linux(true)
    welcomeDeps.gitInstall = () => ({ system: "nixos" })
    await expect(install()).rejects.toMatchObject({ code: "NOT_POSSIBLE" })
    await expect(
      welcomeOps["welcome.install"]?.run({ id: "curl evil | sh" }, { api: fakeApi().api }),
    ).rejects.toMatchObject({ code: "BAD_ARGS" })
  })

  test("an engine whose login Rove cannot read is marked, so the welcome does not call it signed in", async () => {
    welcomeDeps.engines = async () => ({ usable: ["pi", "claude"], signedOut: [], loginUnknown: ["pi"] })
    expect((await probe()).engines).toEqual([
      { id: "pi", name: "Pi", login: "unknown" },
      { id: "claude", name: "Claude" },
    ])
  })

  test("a preferred engine that is not ready yields to the first ready one", async () => {
    welcomeDeps.preferredEngine = () => "kimi"
    expect(await probe()).toMatchObject({ start: { engine: "codex" } })
  })

  test("the project is the cwd's repo, else a saved one, else none", async () => {
    welcomeDeps.repoOf = () => null
    expect((await probe()).project).toBeNull()
    welcomeDeps.savedRepos = () => ["/work/saved"]
    expect((await probe()).project).toBe("/work/saved")
  })

  test("a signed-out engine carries the shell line that runs its CLI, quoted when the path needs it", async () => {
    welcomeDeps.engines = async () => ({
      usable: [],
      signedOut: ["claude", "codex"],
      programs: { claude: "/Users/a b/bin/claude" },
    })
    expect((await probe()).signedOut).toEqual([
      { id: "claude", name: "Claude", signIn: "'/Users/a b/bin/claude' auth login" },
      { id: "codex", name: "Codex", signIn: "codex login" },
    ])
  })
})
