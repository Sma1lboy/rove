import {
  completeRepoInput,
  nameOrPath,
  resolveRepoInput,
  splitRepoInput,
} from "@/tui/component/new-task-dialog/repo-field"
import { describe, expect, it } from "vitest"

describe("splitRepoInput", () => {
  it("splits a resolved path into the name and the directory that locates it", () => {
    expect(splitRepoInput("/Users/me/i/quokka", true)).toEqual({ name: "quokka", dir: "/Users/me/i/" })
  })

  it("leaves an UNRESOLVED value verbatim — a half-typed path is not a name", () => {
    expect(splitRepoInput("/Users/me/i/quo", false)).toEqual({ name: "/Users/me/i/quo", dir: "" })
  })

  it("has nothing to split when the value has no directory part", () => {
    expect(splitRepoInput("quokka", true)).toEqual({ name: "quokka", dir: "" })
  })
})

describe("resolveRepoInput", () => {
  it("keeps native Windows input intact and recognizes saved aliases when displaying a name", () => {
    expect(resolveRepoInput("C:\\Projects\\demo", ["C:/other/demo"])).toEqual({
      kind: "path",
      path: "C:\\Projects\\demo",
    })
    expect(nameOrPath("C:\\Projects\\demo", ["c:/Projects/demo"])).toBe("demo")
    expect(nameOrPath("C:\\Projects\\different", ["C:/other/different"])).toBe("C:\\Projects\\different")
  })
  const repos = ["/Users/me/i/quokka", "/Users/me/i/wombat"]

  it("resolves a known name to its one path", () => {
    expect(resolveRepoInput("quokka", repos)).toEqual({ kind: "path", path: "/Users/me/i/quokka" })
  })

  it("REFUSES a name two saved repos share, rather than picking one", () => {
    const dupes = ["/Users/me/a/app", "/Users/me/b/app"]
    expect(resolveRepoInput("app", dupes)).toEqual({ kind: "ambiguous", name: "app", matches: dupes })
  })

  it("passes a path straight through — it is already the answer", () => {
    expect(resolveRepoInput("/tmp/elsewhere", repos)).toEqual({ kind: "path", path: "/tmp/elsewhere" })
    expect(resolveRepoInput("~/i/quokka", repos)).toEqual({ kind: "path", path: "~/i/quokka" })
  })

  it("leaves an unknown name alone so validateRepoPath owns the error", () => {
    expect(resolveRepoInput("nosuchrepo", repos)).toEqual({ kind: "path", path: "nosuchrepo" })
  })

  it("treats an empty value as an empty path, not as a name matching nothing", () => {
    expect(resolveRepoInput("   ", repos)).toEqual({ kind: "path", path: "" })
  })
})

describe("nameOrPath (what the field should hold)", () => {
  const repos = ["/Users/me/i/quokka", "/Users/me/i/wombat"]

  it("uses the name when the name round-trips back to that path", () => {
    expect(nameOrPath("/Users/me/i/quokka", repos)).toBe("quokka")
  })

  it("keeps the PATH when the name is ambiguous — it identifies nothing", () => {
    const dupes = ["/Users/me/a/app", "/Users/me/b/app"]
    expect(nameOrPath("/Users/me/a/app", dupes)).toBe("/Users/me/a/app")
    expect(nameOrPath("/Users/me/b/app", dupes)).toBe("/Users/me/b/app")
  })

  it("keeps the PATH for a repo outside the saved list", () => {
    expect(nameOrPath("/tmp/scratch", repos)).toBe("/tmp/scratch")
  })
})

describe("completeRepoInput", () => {
  const repos = ["/Users/me/i/quokka", "/Users/me/i/rove"]

  it("walks browse mode one directory DOWN, dropdown still open", () => {
    expect(
      completeRepoInput({
        value: "/Users/me/",
        mode: "browse",
        highlighted: "i",
        baseExpanded: "/Users/me/",
        repoOptions: repos,
      }),
    ).toEqual({ value: "/Users/me/i/", collapse: false })
  })

  it("completes a saved row to its NAME and closes behind it", () => {
    expect(
      completeRepoInput({
        value: "quo",
        mode: "saved",
        highlighted: "/Users/me/i/quokka",
        repoOptions: repos,
        baseExpanded: "",
      }),
    ).toEqual({ value: "quokka", collapse: true })
  })

  it("keeps the PATH when the completed name would be ambiguous", () => {
    const dupes = ["/Users/me/a/app", "/Users/me/b/app"]
    expect(
      completeRepoInput({
        value: "app",
        mode: "saved",
        highlighted: "/Users/me/a/app",
        repoOptions: dupes,
        baseExpanded: "",
      }),
    ).toEqual({ value: "/Users/me/a/app", collapse: true })
  })

  it("returns null with nothing highlighted — Tab keeps its other job", () => {
    expect(
      completeRepoInput({ value: "zzz", mode: "saved", highlighted: undefined, baseExpanded: "", repoOptions: repos }),
    ).toBeNull()
  })

  it("returns null when the value ALREADY is the completion", () => {
    expect(
      completeRepoInput({
        value: "quokka",
        mode: "saved",
        highlighted: "/Users/me/i/quokka",
        repoOptions: repos,
        baseExpanded: "",
      }),
    ).toBeNull()
  })
})
