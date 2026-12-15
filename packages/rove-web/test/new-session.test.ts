import { describe, expect, test } from "bun:test"
import { withRefs } from "../src/attachments.tsx"
import {
  NO_TUNE,
  REPO_CAP,
  defaultEngineId,
  digitRow,
  engineChipLabel,
  modelChipLabel,
  modelChoices,
  offeredEngines,
  partialRoundId,
  repoChipLabel,
  spawnArgs,
  startInCheckout,
  toggleEngine,
  toggleRepo,
  tuneFor,
} from "../src/new-session.ts"

test("a single stored image can be the entire first message", () => {
  const image = { id: "1", name: "photo.png", mime: "image/png", size: 42 }
  expect(withRefs("", [image])).toBe("")
  const prompt = withRefs("", [{ ...image, path: "/tmp/photo.png", kind: "image" }])
  const args = spawnArgs({ repos: [{ repo: "/work", baseRef: "" }], engine: "codex", model: "", branch: "", prompt })
  expect(args.prompt).toBe("images[0]: /tmp/photo.png")
})

const engine = {
  id: "alpha",
  models: [{ id: "m-big", label: "Big" }, { id: "m-small" }],
  effortLevels: ["low", "high"],
}

describe("engines a picker offers", () => {
  const list = [
    { id: "claude", name: "Claude", enabled: true, ready: true },
    { id: "codex", name: "Codex", enabled: false, ready: true },
    { id: "pi", name: "Pi", ready: false },
    { id: "bob", name: "Bob" },
  ]

  test("an engine switched off in Settings or not installed is not offered; an older bridge's row with no flag still is", () => {
    expect(offeredEngines(list).map((e) => e.id)).toEqual(["claude", "pi", "bob"])
    expect(offeredEngines([...list, { id: "copilot", name: "Copilot", installed: false }]).map((e) => e.id)).toEqual([
      "claude",
      "pi",
      "bob",
    ])
  })

  test("a task's own engine stays pickable even when it is switched off", () => {
    expect(offeredEngines(list, "codex").map((e) => e.id)).toEqual(["claude", "codex", "pi", "bob"])
  })

  test("the preselected engine is never a disabled one: the first ready of what is offered", () => {
    expect(defaultEngineId(offeredEngines(list.slice(1)))).toBe("bob")
    expect(defaultEngineId(offeredEngines([{ id: "pi", enabled: true, ready: false }]))).toBe("pi")
    expect(defaultEngineId([])).toBe("")
  })

  test("the preferred engine is preselected whenever offered, ready or not; a switched-off one falls to the first ready", () => {
    const offered = offeredEngines(list)
    expect(defaultEngineId(offered, "bob")).toBe("bob")
    expect(defaultEngineId(offered, "codex")).toBe("claude")
    expect(defaultEngineId(offered, "pi")).toBe("pi")
  })
})

describe("New session composer", () => {
  test("the menu offers the engine's default first, then exactly the registry's models and levels", () => {
    expect(modelChoices(engine, "Default")).toEqual([
      { id: "", label: "Default" },
      { id: "m-big", label: "Big" },
      { id: "m-small", label: "m-small" },
    ])
  })

  test("an engine with no model flag offers nothing to pick", () => {
    expect(modelChoices({ id: "x", acceptsModel: false, models: [{ id: "m" }] }, "Default")).toEqual([])
    expect(modelChoices(undefined, "Default")).toEqual([])
  })

  test("a draft's pick for an engine keeps only the model and level that engine still offers", () => {
    expect(tuneFor(engine, { model: "m-big", effort: "high" })).toEqual({ model: "m-big", effort: "high" })
    expect(tuneFor(engine, { model: "gone", effort: "ultra" })).toEqual(NO_TUNE)
    expect(tuneFor({ id: "x", acceptsModel: false, models: [{ id: "m" }] }, { model: "m", effort: "" })).toEqual(
      NO_TUNE,
    )
    expect(tuneFor(engine, undefined)).toEqual(NO_TUNE)
  })

  test("an engine with unknown models still offers its default", () => {
    expect(modelChoices({ id: "x", models: null }, "Default")).toEqual([{ id: "", label: "Default" }])
  })

  test("the chip reads the picked model, and its own name when nothing is pinned", () => {
    const models = modelChoices(engine, "Default")
    expect(modelChipLabel(models, "m-big", "Model")).toBe("Big")
    expect(modelChipLabel(models, "", "Model")).toBe("Model")
  })

  test("digits 1-9 pick that row of the open list; 0, letters and rows past the end pick nothing", () => {
    expect(digitRow("1", 3)).toBe(0)
    expect(digitRow("3", 3)).toBe(2)
    expect(digitRow("4", 3)).toBeNull()
    expect(digitRow("0", 3)).toBeNull()
    expect(digitRow("a", 3)).toBeNull()
    expect(digitRow("12", 20)).toBeNull()
  })

  test("the repo chip names the primary and counts the rest", () => {
    expect(repoChipLabel(["/w/app"])).toBe("app")
    expect(repoChipLabel(["/w/app", "/w/lib", "/w/docs"])).toBe("app +2")
    expect(repoChipLabel(["/w/app"], ["org/extra"])).toBe("app +1")
    expect(repoChipLabel([], ["org/first", "org/second"])).toBe("org/first +1")
    expect(repoChipLabel([])).toBe("")
  })

  test("Start spawns on the primary repo with the prompt, and pins only what was picked", () => {
    const one = {
      repos: [{ repo: "/w/app", baseRef: "" }],
      branch: "",
      engine: "alpha",
      prompt: "fix it",
      model: "",
    }
    expect(spawnArgs(one)).toEqual({ repo: "/w/app", prompt: "fix it", engine: "alpha" })
    expect(spawnArgs({ ...one, repos: [{ repo: "/w/app", baseRef: "dev" }], model: "m-big", effort: "max" })).toEqual({
      repo: "/w/app",
      prompt: "fix it",
      engine: "alpha",
      baseBranch: "dev",
      model: "m-big",
      effort: "max",
    })
  })

  test("Later carries the prompt as the scheduled first message, not as one to deliver now", () => {
    const at = new Date("2026-11-11T09:00:00.000Z")
    const draft = { repos: [{ repo: "/w/app", baseRef: "" }], branch: "", engine: "", prompt: "nightly sweep" }
    expect(spawnArgs({ ...draft, at, model: "" })).toEqual({
      repo: "/w/app",
      title: "nightly sweep",
      scheduleAt: "2026-11-11T09:00:00.000Z",
      schedulePrompt: "nightly sweep",
    })
  })

  test("further picks become extraRepos in pick order, each with its own base; the branch name is shared", () => {
    expect(
      spawnArgs({
        repos: [
          { repo: "/w/web", baseRef: "main" },
          { repo: "/w/api", baseRef: "dev" },
          { repo: "/w/docs", baseRef: "" },
        ],
        branch: "feat/x",
        engine: "",
        prompt: "go",
        model: "",
      }),
    ).toEqual({
      repo: "/w/web",
      baseBranch: "main",
      extraRepos: [{ repo: "/w/api", baseRef: "dev" }, { repo: "/w/docs" }],
      branch: "feat/x",
      prompt: "go",
    })
  })

  test("a branch name left over from a dropped second repo is not sent for a single repo", () => {
    expect(
      spawnArgs({
        repos: [{ repo: "/w/web", baseRef: "" }],
        branch: "feat/x",
        engine: "",
        prompt: "go",
        model: "",
      }),
    ).toEqual({ repo: "/w/web", prompt: "go" })
  })

  test("picking appends, un-picking removes, the primary's removal promotes the next pick, the cap holds", () => {
    expect(toggleRepo(["/a"], "/b")).toEqual(["/a", "/b"])
    expect(toggleRepo(["/a", "/b", "/c"], "/a")).toEqual(["/b", "/c"])
    expect(toggleRepo(["/a", "/b"], "/b")).toEqual(["/a"])
    const full = Array.from({ length: REPO_CAP }, (_, i) => `/r${i}`)
    expect(toggleRepo(full, "/extra")).toEqual(full)
    expect(toggleRepo(["/a", "/b"], "/c", 2)).toEqual(["/a", "/b"])
    expect(toggleRepo(["/a", "/b"], "/a", 2)).toEqual(["/b"])
  })

  test("several engines fan out as one attempt each; no shared branch or model rides along", () => {
    const compare = {
      repos: [
        { repo: "/w/app", baseRef: "dev" },
        { repo: "/w/api", baseRef: "" },
      ],
      branch: "shared",
      engine: "alpha",
      engines: ["alpha", "beta", "gamma"],
      prompt: "fix it",
      model: "m-big",
      effort: "high",
    }
    expect(spawnArgs(compare)).toEqual({
      repo: "/w/app",
      baseBranch: "dev",
      extraRepos: [{ repo: "/w/api" }],
      prompt: "fix it",
      agents: "alpha:1,beta:1,gamma:1",
    })
    expect(spawnArgs({ ...compare, repos: [{ repo: "/w/app", baseRef: "" }], engines: ["alpha"] })).toEqual({
      repo: "/w/app",
      prompt: "fix it",
      engine: "alpha",
      model: "m-big",
      effort: "high",
    })
  })

  test("the compare list keeps pick order, never empties, and the chip names the first two", () => {
    expect(toggleEngine(["a"], "b")).toEqual(["a", "b"])
    expect(toggleEngine(["a", "b"], "a")).toEqual(["b"])
    expect(toggleEngine(["a"], "a")).toEqual(["a"])
    expect(engineChipLabel(["Claude"])).toBe("Claude")
    expect(engineChipLabel(["Claude", "Codex"])).toBe("Claude + Codex")
    expect(engineChipLabel(["Claude", "Codex", "Pi", "Omp"])).toBe("Claude + Codex +2")
  })

  test("a partial fan-out leaves its round to open; any other failure leaves nothing", () => {
    const refusal = (code: string, detail?: Record<string, unknown>) =>
      Object.assign(new Error("add delivered 1/2"), { code, detail })
    expect(partialRoundId(refusal("PARTIAL_FANOUT", { groupId: "g1", count: 1 }))).toBe("g1")
    expect(partialRoundId(refusal("PARTIAL_FANOUT", { count: 1 }))).toBeUndefined()
    expect(partialRoundId(refusal("UNKNOWN_ENGINE", { groupId: "g1" }))).toBeUndefined()
    expect(partialRoundId("PARTIAL_FANOUT")).toBeUndefined()
  })
})

describe("Start with Worktree off", () => {
  function bridge() {
    const calls: Array<[string, Record<string, unknown> | undefined]> = []
    const request = async <T>(op: string, args?: Record<string, unknown>): Promise<T> => {
      calls.push([op, args])
      if (op === "task.openCheckout") return { taskId: "S1" } as T
      return {} as T
    }
    return { calls, request }
  }

  test("the session is a row of its own, titled from the prompt, and the engine starts in that row", async () => {
    const { calls, request } = bridge()

    const id = await startInCheckout(
      request,
      "/w/rove",
      "codex",
      "fix the flaky login test",
      "fix the flaky login test @a.png",
      undefined,
      { model: "gpt-5", effort: "high" },
    )

    expect(id).toBe("S1")
    expect(calls).toEqual([
      [
        "task.openCheckout",
        { repo: "/w/rove", engine: "codex", title: "fix the flaky login test", model: "gpt-5", effort: "high" },
      ],
      ["tab.new", { taskId: "S1", kind: "engine", engine: "codex", prompt: "fix the flaky login test @a.png" }],
    ])
  })

  test("the session is handed over as soon as it exists, before the engine confirms the first message", async () => {
    let deliver = () => {}
    const request = async <T>(op: string): Promise<T> => {
      if (op === "task.openCheckout") return { taskId: "S1" } as T
      return new Promise<T>((resolve) => {
        deliver = () => resolve({} as T)
      })
    }
    let handed = (_id: string) => {}
    const opened = new Promise<string>((resolve) => {
      handed = resolve
    })
    const started = startInCheckout(request, "/w/rove", "codex", "go", "go", undefined, NO_TUNE, undefined, (id) => {
      handed(id)
      return () => {}
    })
    expect(await opened).toBe("S1")
    deliver()
    expect(await started).toBe("S1")
  })

  test("Later writes the schedule with the session and opens no engine before it is due", async () => {
    const { request, calls } = bridge()
    const at = new Date("2026-11-11T09:00:00.000Z")
    await startInCheckout(request, "/w/rove", "", "plan the release", "plan the release @a.png", at)
    expect(calls).toEqual([
      [
        "task.openCheckout",
        {
          repo: "/w/rove",
          title: "plan the release",
          scheduleAt: "2026-11-11T09:00:00.000Z",
          schedulePrompt: "plan the release @a.png",
        },
      ],
    ])
  })
})
